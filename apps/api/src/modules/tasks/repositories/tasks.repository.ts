import { searchPattern } from '../../../common/pagination';
import { Injectable } from '@nestjs/common';
import {
  enumTable,
  modules,
  projects,
  taskDescriptionEntries,
  taskMembers,
  taskTimeEntries,
  tasks,
} from '@research-tracker/migrations';
import {
  and,
  between,
  desc,
  eq,
  exists,
  getTableColumns,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import { DrizzleService } from '../../../db/drizzle.service';
import { getRequestContext } from '../../../db/request-context';
import { paperListAccess } from '../../project-modules/repositories/paper-list-access';
import type { TaskListOrderOptions } from '../dto/task-list-query.dto';

const trimmedPaperTitle = sql<string | null>`btrim(${modules.title})`;
const trimmedPaperShortTitle = sql<string | null>`btrim(${modules.shortTitle})`;
const linkedToSortLabel = sql<string>`case
    when ${tasks.moduleId} is not null then
      case when ${modules.id} is null then 'Unknown module'
        else coalesce(nullif(${trimmedPaperShortTitle}, ''),
          nullif(${trimmedPaperTitle}, ''), 'Untitled paper')
      end
    when ${tasks.projectId} is not null then coalesce(${projects.title}, 'Unknown project')
    else 'General'
  end`;

function taskListOrder(
  { sortBy, sortDirection, includeShared }: TaskListOrderOptions,
  tenantId: string,
) {
  const defaultOrder = [desc(tasks.createdAt), desc(tasks.id)];
  if (!sortBy) return defaultOrder;

  const statusRank = sql`case (select ${enumTable.value} from ${enumTable}
      where ${enumTable.id} = ${tasks.statusId} and ${enumTable.category} = 'task_status')
    when 'To do' then 1 when 'Underway' then 2 when 'Waiting' then 3 when 'Complete' then 4 end`;
  const priorityRank = sql`case (select ${enumTable.value} from ${enumTable}
      where ${enumTable.id} = ${tasks.priorityId} and ${enumTable.category} = 'importance')
    when 'Critical' then 1 when 'High' then 2 when 'Medium' then 3 when 'Low' then 4 end`;
  const title = sql`lower(${tasks.title})`;
  const sortKeys = {
    task: title,
    description: sql`case when btrim(${tasks.description}) <> '' then lower(${tasks.description}) end`,
    // Rows from another workspace never show their parent's name.
    linkedTo: includeShared
      ? sql`lower(case when ${tasks.tenantId} <> ${tenantId} then 'Shared with you' else ${linkedToSortLabel} end)`
      : sql`lower(${linkedToSortLabel})`,
    status: statusRank,
    priority: priorityRank,
    due: tasks.dueDate,
    est: tasks.estimatedHours,
    logged: sql`coalesce((select sum(${taskTimeEntries.durationSeconds})
      from ${taskTimeEntries} where ${taskTimeEntries.taskId} = ${tasks.id}), 0)`,
    created: tasks.createdAt,
  } satisfies Record<typeof sortBy, SQLWrapper>;
  const direction = sortDirection === 'desc' ? sql`desc` : sql`asc`;
  const primary = sql`${sortKeys[sortBy]} ${direction} nulls last`;
  return sortBy === 'due'
    ? [
        primary,
        sql`${priorityRank} asc nulls last`,
        sql`${title} asc`,
        ...defaultOrder,
      ]
    : [primary, ...defaultOrder];
}

type TasksWriteDatabase = Pick<
  DrizzleService['db'],
  'select' | 'insert' | 'update' | 'delete'
>;

type TaskLink = Pick<typeof tasks.$inferSelect, 'moduleId' | 'projectId'>;

@Injectable()
export class TasksRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  private async withinTransaction<T>(
    operation: (db: TasksWriteDatabase) => Promise<T>,
  ): Promise<T> {
    const context = getRequestContext();

    if (context) {
      return operation(context.tx);
    }

    return this.drizzle.db.transaction((tx) => operation(tx));
  }

  /**
   * A task is hidden while its project or paper is archived. That must not
   * depend on the caller being able to read the parent: an invitee can hold one
   * task inside a project that is otherwise closed to them. The database
   * function reveals nothing but that, and only for the caller's own tasks.
   */
  private activeParentCondition() {
    return or(
      and(isNull(tasks.projectId), isNull(tasks.moduleId)),
      sql`public.task_parents_active(${tasks.id})`,
    );
  }

  async findById(tenantId: string, taskId: string) {
    const [task] = await this.drizzle.db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.tenantId, tenantId),
          eq(tasks.id, taskId),
          this.activeParentCondition(),
        ),
      );
    return task;
  }

  /** Tenant-agnostic lookup — used for "tasks shared with me" access, where the
   * caller may not be a member of the tenant that owns the task at all. */
  async findByIdGlobal(taskId: string) {
    const [task] = await this.drizzle.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.id, taskId), this.activeParentCondition()));
    return task;
  }

  /** All tasks the given user created, across every tenant. */
  async findByCreator(userId: string) {
    return this.drizzle.db
      .select()
      .from(tasks)
      .where(and(eq(tasks.createdBy, userId), this.activeParentCondition()));
  }

  async findByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return this.drizzle.db
      .select()
      .from(tasks)
      .where(and(inArray(tasks.id, ids), this.activeParentCondition()));
  }

  async findVisibleByTenant(
    tenantId: string,
    callerUserId: string,
    offset: number,
    limit: number,
    projectId?: string,
    search?: string,
    projectOnly = false,
    statuses?: string[],
    priorities?: string[],
    moduleId?: string,
    options: TaskListOrderOptions = {},
  ) {
    const { includeShared } = options;
    const accessCondition = or(
      eq(tasks.createdBy, callerUserId),
      exists(
        this.drizzle.db
          .select({ id: taskMembers.id })
          .from(taskMembers)
          .where(
            and(
              includeShared
                ? eq(taskMembers.tenantId, tasks.tenantId)
                : eq(taskMembers.tenantId, tenantId),
              eq(taskMembers.taskId, tasks.id),
              eq(taskMembers.userId, callerUserId),
            ),
          ),
      ),
    );

    // Looked up first, so the list never scans other workspaces' tasks.
    const sharedIds = includeShared
      ? (
          await this.drizzle.db
            .select({ id: taskMembers.taskId })
            .from(taskMembers)
            .where(eq(taskMembers.userId, callerUserId))
        ).map((row) => row.id)
      : [];
    const conditions = [
      sharedIds.length
        ? or(
            eq(tasks.tenantId, tenantId),
            and(
              inArray(tasks.id, sharedIds),
              ne(tasks.createdBy, callerUserId),
            ),
          )
        : eq(tasks.tenantId, tenantId),
      accessCondition,
      this.activeParentCondition(),
    ];

    if (projectId) {
      conditions.push(eq(tasks.projectId, projectId));
    }
    if (moduleId) conditions.push(eq(tasks.moduleId, moduleId));
    if (projectOnly) conditions.push(isNull(tasks.moduleId));
    if (search) {
      const pattern = searchPattern(search);
      conditions.push(
        or(
          ilike(tasks.displayId, pattern),
          ilike(tasks.title, pattern),
          ilike(tasks.description, pattern),
          exists(
            this.drizzle.db
              .select({ id: projects.id })
              .from(projects)
              .where(
                and(
                  eq(projects.id, tasks.projectId),
                  ilike(projects.title, pattern),
                ),
              ),
          ),
          exists(
            this.drizzle.db
              .select({ id: modules.id })
              .from(modules)
              .where(
                and(
                  eq(modules.id, tasks.moduleId),
                  or(
                    ilike(modules.shortTitle, pattern),
                    ilike(modules.title, pattern),
                  ),
                ),
              ),
          ),
        ),
      );
    }

    if (statuses?.length) {
      conditions.push(
        inArray(
          tasks.statusId,
          this.drizzle.db
            .select({ id: enumTable.id })
            .from(enumTable)
            .where(
              and(
                eq(enumTable.category, 'task_status'),
                inArray(enumTable.value, statuses),
              ),
            ),
        ),
      );
    }

    if (priorities?.length) {
      conditions.push(
        inArray(
          tasks.priorityId,
          this.drizzle.db
            .select({ id: enumTable.id })
            .from(enumTable)
            .where(
              and(
                eq(enumTable.category, 'importance'),
                inArray(enumTable.value, priorities),
              ),
            ),
        ),
      );
    }

    const { due, today, calendar } = options;
    if (calendar) {
      conditions.push(between(tasks.dueDate, calendar.from, calendar.through));
    }
    const localDate = sql`${today}::date`;
    const during = (days: number) =>
      between(
        tasks.dueDate,
        localDate,
        sql`${localDate} + ${days - 1}::integer`,
      );
    if (due === 'none') {
      conditions.push(isNull(tasks.dueDate));
    } else if (due && today) {
      conditions.push(
        due === 'overdue' ? lt(tasks.dueDate, localDate) : during(Number(due)),
      );
    }
    const whereCondition = and(...conditions);
    const isOpen = sql`${tasks.statusId} is null or ${tasks.statusId} not in (select ${enumTable.id} from ${enumTable} where ${enumTable.category} = 'task_status' and ${enumTable.value} = 'Complete')`;
    const priority = sql`(select ${enumTable.value} from ${enumTable} where ${enumTable.id} = ${tasks.priorityId} and ${enumTable.category} = 'importance')`;
    const countOpen = (condition: SQLWrapper) =>
      sql<number>`count(*) filter (where (${isOpen}) and ${condition})::int`;

    const taskRows = this.drizzle.db.select(getTableColumns(tasks)).from(tasks);
    const orderedRows =
      options.sortBy === 'linkedTo'
        ? taskRows
            .leftJoin(
              modules,
              and(
                eq(modules.id, tasks.moduleId),
                eq(modules.tenantId, tasks.tenantId),
                paperListAccess(this.drizzle.db, callerUserId),
              ),
            )
            .leftJoin(
              projects,
              and(
                isNull(tasks.moduleId),
                eq(projects.id, tasks.projectId),
                eq(projects.tenantId, tasks.tenantId),
                isNull(projects.archivedAt),
              ),
            )
        : taskRows;

    const [data, countResult] = await Promise.all([
      orderedRows
        .where(whereCondition)
        .orderBy(...taskListOrder(options, tenantId))
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`count(*)::int`,
          open: sql<number>`count(*) filter (where ${isOpen})::int`,
          ...(today && !due
            ? {
                overdue: countOpen(sql`${tasks.dueDate} < ${localDate}`),
                dueSoon: countOpen(during(7)),
                critical: countOpen(sql`${priority} = 'Critical'`),
                high: countOpen(sql`${priority} = 'High'`),
                medium: countOpen(sql`${priority} = 'Medium'`),
                low: countOpen(sql`${priority} = 'Low'`),
              }
            : {}),
        })
        .from(tasks)
        .where(whereCondition),
    ]);

    const totals = countResult[0];
    return {
      data,
      totalItems: totals?.count ?? 0,
      summary: {
        open: totals?.open ?? 0,
        ...(totals?.overdue !== undefined && {
          overdue: totals.overdue,
          dueSoon: totals.dueSoon,
          critical: totals.critical,
          high: totals.high,
          medium: totals.medium,
          low: totals.low,
        }),
      },
    };
  }

  async findLinkedLabels(
    tenantId: string,
    callerUserId: string,
    links: TaskLink[],
  ) {
    const moduleIds = new Set<string>();
    const projectIds = new Set<string>();
    for (const { moduleId, projectId } of links) {
      if (moduleId) moduleIds.add(moduleId);
      if (projectId) projectIds.add(projectId);
    }

    const labels = {
      papers: new Map<string, { label: string; title: string | null }>(),
      projects: new Map<string, string>(),
    };
    if (!moduleIds.size && !projectIds.size) return labels;

    const paperNames = this.drizzle.db
      .select({
        id: modules.id,
        kind: sql<'paper' | 'project'>`'paper'`,
        title: trimmedPaperTitle,
        shortTitle: trimmedPaperShortTitle,
      })
      .from(modules)
      .where(
        and(
          inArray(modules.id, [...moduleIds]),
          eq(modules.tenantId, tenantId),
          isNull(modules.archivedAt),
          sql<boolean>`public.paper_parent_active(${modules.id})`,
          paperListAccess(this.drizzle.db, callerUserId),
        ),
      );
    // The Projects list relies on the request's row rules, including for General.
    const projectNames = this.drizzle.db
      .select({
        id: projects.id,
        kind: sql<'paper' | 'project'>`'project'`,
        title: projects.title,
        shortTitle: sql<string | null>`null::text`,
      })
      .from(projects)
      .where(
        and(
          inArray(projects.id, [...projectIds]),
          eq(projects.tenantId, tenantId),
          isNull(projects.archivedAt),
        ),
      );

    const names = await (moduleIds.size && projectIds.size
      ? paperNames.unionAll(projectNames)
      : moduleIds.size
        ? paperNames
        : projectNames);
    for (const { id, kind, title, shortTitle } of names) {
      if (kind === 'paper') {
        labels.papers.set(id, {
          label: shortTitle || title || 'Untitled paper',
          title,
        });
      } else if (title !== null) {
        labels.projects.set(id, title);
      }
    }
    return labels;
  }

  async create(values: {
    tenantId: string;
    projectId?: string;
    moduleId?: string;
    createdBy: string;
    title: string;
    description?: string;
    statusId?: string;
    priorityId?: string;
    visibilityId?: string;
    workingWith?: string;
    estimatedHours?: string;
    dueDate?: string;
    displayId?: string;
  }) {
    return this.withinTransaction(async (tx) => {
      const [task] = await tx.insert(tasks).values(values).returning();

      if (!task) return undefined;

      if (task.description?.trim()) {
        await tx.insert(taskDescriptionEntries).values({
          taskId: task.id,
          content: task.description,
          createdAt: task.createdAt,
          updatedAt: task.createdAt,
        });
      }

      return task;
    });
  }

  async update(
    tenantId: string,
    taskId: string,
    values: Partial<{
      title: string;
      description: string;
      statusId: string;
      priorityId: string;
      visibilityId: string;
      workingWith: string | null;
      estimatedHours: string | null;
      dueDate: string | null;
      projectId: string | null;
      moduleId: string | null;
    }>,
  ) {
    const [task] = await this.drizzle.db
      .update(tasks)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(tasks.tenantId, tenantId), eq(tasks.id, taskId)))
      .returning();
    return task;
  }

  async delete(tenantId: string, taskId: string) {
    const [task] = await this.drizzle.db
      .delete(tasks)
      .where(and(eq(tasks.tenantId, tenantId), eq(tasks.id, taskId)))
      .returning();
    return task;
  }

  async findDescriptionEntries(tenantId: string, taskId: string) {
    return this.drizzle.db
      .select({
        id: taskDescriptionEntries.id,
        taskId: taskDescriptionEntries.taskId,
        content: taskDescriptionEntries.content,
        createdAt: taskDescriptionEntries.createdAt,
        updatedAt: taskDescriptionEntries.updatedAt,
      })
      .from(taskDescriptionEntries)
      .innerJoin(tasks, eq(tasks.id, taskDescriptionEntries.taskId))
      .where(
        and(
          eq(tasks.tenantId, tenantId),
          eq(tasks.id, taskId),
          this.activeParentCondition(),
        ),
      )
      .orderBy(
        desc(taskDescriptionEntries.updatedAt),
        desc(taskDescriptionEntries.id),
      );
  }

  private async mutateDescriptionEntries(
    tenantId: string,
    taskId: string,
    mutation: (tx: TasksWriteDatabase) => Promise<boolean>,
  ) {
    return this.withinTransaction(async (tx) => {
      const [parent] = await tx
        .select({ id: tasks.id })
        .from(tasks)
        .where(
          and(
            eq(tasks.tenantId, tenantId),
            eq(tasks.id, taskId),
            this.activeParentCondition(),
          ),
        )
        .for('update');

      if (!parent) return undefined;

      const changed = await mutation(tx);
      if (!changed) return undefined;

      const [task] = await tx
        .update(tasks)
        .set({
          description: sql<string | null>`(
            SELECT string_agg(
              ${taskDescriptionEntries.content},
              E'\n\n'
              ORDER BY
                ${taskDescriptionEntries.updatedAt} DESC,
                ${taskDescriptionEntries.id} DESC
            )
            FROM ${taskDescriptionEntries}
            WHERE ${taskDescriptionEntries.taskId} = ${taskId}
          )`,
          updatedAt: sql`now()`,
        })
        .where(and(eq(tasks.tenantId, tenantId), eq(tasks.id, taskId)))
        .returning();

      return task;
    });
  }

  async appendDescriptionEntry(
    tenantId: string,
    taskId: string,
    content: string,
  ) {
    return this.mutateDescriptionEntries(tenantId, taskId, async (tx) => {
      await tx.insert(taskDescriptionEntries).values({
        taskId,
        content,
      });

      return true;
    });
  }

  async updateDescriptionEntry(
    tenantId: string,
    taskId: string,
    entryId: string,
    content: string,
  ) {
    return this.mutateDescriptionEntries(tenantId, taskId, async (tx) => {
      const [entry] = await tx
        .update(taskDescriptionEntries)
        .set({
          content,
          updatedAt: sql`now()`,
        })
        .where(
          and(
            eq(taskDescriptionEntries.taskId, taskId),
            eq(taskDescriptionEntries.id, entryId),
          ),
        )
        .returning({ id: taskDescriptionEntries.id });

      return Boolean(entry);
    });
  }

  async deleteDescriptionEntry(
    tenantId: string,
    taskId: string,
    entryId: string,
  ) {
    return this.mutateDescriptionEntries(tenantId, taskId, async (tx) => {
      const [entry] = await tx
        .delete(taskDescriptionEntries)
        .where(
          and(
            eq(taskDescriptionEntries.taskId, taskId),
            eq(taskDescriptionEntries.id, entryId),
          ),
        )
        .returning({ id: taskDescriptionEntries.id });

      return Boolean(entry);
    });
  }
}
