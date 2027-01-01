import { ConflictException, Injectable } from '@nestjs/common';
import {
  enumTable,
  modules,
  notes,
  projectCollaborators,
  projects,
  tasks,
} from '@research-tracker/migrations';
import {
  and,
  asc,
  desc,
  eq,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DrizzleService } from '../../../db/drizzle.service';
import { searchPattern } from '../../../common/pagination';
import { noteVisibleTo } from '../../notes/repositories/shared-note';
import { paperListAccess } from '../../project-modules/repositories/paper-list-access';
import type { ProjectListOptions } from '../dto/list-projects.dto';

// The order people work through, matching the Projects page status filter.
const STATUS_ORDER = [
  'Proposed',
  'Active',
  'Stalled',
  'Complete',
  'Parked',
  'Closed',
];

@Injectable()
export class ProjectsRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findById(tenantId: string, projectId: string) {
    const [project] = await this.drizzle.db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.id, projectId),
          isNull(projects.archivedAt),
        ),
      );
    return project;
  }

  /** Tenant-agnostic single-project fetch, used to resolve a project's own tenant. */
  async findByIdGlobal(projectId: string) {
    const [project] = await this.drizzle.db
      .select()
      .from(projects)
      .where(and(eq(projects.id, projectId), isNull(projects.archivedAt)));
    return project;
  }

  async findArchivedById(tenantId: string, projectId: string) {
    const [project] = await this.drizzle.db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.id, projectId),
          isNotNull(projects.archivedAt),
        ),
      );
    return project;
  }

  async findArchivedByTenant(tenantId: string, ownerUserId: string) {
    return this.drizzle.db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.userId, ownerUserId),
          isNotNull(projects.archivedAt),
        ),
      )
      .orderBy(desc(projects.archivedAt), desc(projects.id));
  }
  async findGeneralByTenant(tenantId: string) {
    const [project] = await this.drizzle.db
      .select()
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          isNull(projects.archivedAt),
          sql`lower(btrim(${projects.title})) = 'general'`,
        ),
      )
      .limit(1);

    return project;
  }

  /** Tenant-agnostic multi-project fetch, for listing across a caller's collaborations. */
  async findAccessiblePageByUser(
    userId: string,
    offset: number,
    limit: number,
  ) {
    const whereCondition = and(
      eq(projectCollaborators.userId, userId),
      isNull(projects.archivedAt),
    );

    const [rows, countResult] = await Promise.all([
      this.drizzle.db
        .selectDistinct({
          project: projects,
        })
        .from(projectCollaborators)
        .innerJoin(
          projects,
          and(
            eq(projects.id, projectCollaborators.projectId),
            eq(projects.tenantId, projectCollaborators.tenantId),
          ),
        )
        .where(whereCondition)
        .orderBy(desc(projects.createdAt), desc(projects.id))
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`
            count(distinct ${projects.id})::int
          `,
        })
        .from(projectCollaborators)
        .innerJoin(
          projects,
          and(
            eq(projects.id, projectCollaborators.projectId),
            eq(projects.tenantId, projectCollaborators.tenantId),
          ),
        )
        .where(whereCondition),
    ]);

    return {
      data: rows.map((row) => row.project),
      totalItems: countResult[0]?.count ?? 0,
    };
  }

  async findActiveByTenant(
    tenantId: string,
    offset: number,
    limit: number,
    search?: string,
  ) {
    const conditions = [
      eq(projects.tenantId, tenantId),
      isNull(projects.archivedAt),
      sql`lower(btrim(${projects.title})) <> 'general'`,
    ];

    if (search) {
      const pattern = searchPattern(search);
      conditions.push(
        or(
          ilike(projects.title, pattern),
          ilike(projects.description, pattern),
          ilike(projects.researchArea, pattern),
        )!,
      );
    }

    const whereCondition = and(...conditions);

    const [data, countResult] = await Promise.all([
      this.drizzle.db
        .select()
        .from(projects)
        .where(whereCondition)
        .orderBy(desc(projects.createdAt), desc(projects.id))
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${enumTable.value} = 'Active')::int`,
        })
        .from(projects)
        .leftJoin(
          enumTable,
          and(
            eq(enumTable.id, projects.statusId),
            eq(enumTable.category, 'project_status'),
          ),
        )
        .where(whereCondition),
    ]);

    return {
      data,
      totalItems: countResult[0]?.count ?? 0,
      summary: { active: countResult[0]?.active ?? 0 },
    };
  }

  /**
   * One page of the Projects list. Searching, filtering and sorting run before
   * paging, so they cover every project. Paper and note counts include only
   * what the caller can open.
   */
  async findListPage(
    tenantId: string,
    callerUserId: string,
    offset: number,
    limit: number,
    search: string | undefined,
    options: ProjectListOptions,
  ) {
    const db = this.drizzle.db;
    const callerMembership = and(
      eq(projectCollaborators.tenantId, projects.tenantId),
      eq(projectCollaborators.projectId, projects.id),
      eq(projectCollaborators.userId, callerUserId),
    );
    const roles = alias(enumTable, 'role_enum');
    const role = sql<string | null>`(${db
      .select({ value: roles.value })
      .from(projectCollaborators)
      .innerJoin(roles, eq(roles.id, projectCollaborators.roleId))
      .where(callerMembership)
      .limit(1)})`;
    const paperCount = sql<number>`(${db
      .select({ count: sql`count(*)::int` })
      .from(modules)
      .where(
        and(
          eq(modules.tenantId, projects.tenantId),
          eq(modules.projectId, projects.id),
          isNull(modules.archivedAt),
          paperListAccess(db, callerUserId),
        ),
      )})`.as('paper_count');
    const noteCount = sql<number>`(${db
      .select({ count: sql`count(*)::int` })
      .from(notes)
      .where(
        and(
          eq(notes.tenantId, projects.tenantId),
          eq(notes.projectId, projects.id),
          noteVisibleTo(db, callerUserId),
          or(
            isNull(notes.moduleId),
            sql`public.note_parents_active(${notes.id})`,
          ),
        ),
      )})`.as('note_count');

    // Another workspace's project needs an explicit membership. Looked up
    // first, so the list never scans those workspaces.
    const sharedIds = options.includeShared
      ? (
          await db
            .select({ id: projectCollaborators.projectId })
            .from(projectCollaborators)
            .where(eq(projectCollaborators.userId, callerUserId))
        ).map((row) => row.id)
      : [];
    const pattern = search ? searchPattern(search) : undefined;
    const where = and(
      sharedIds.length
        ? or(
            eq(projects.tenantId, tenantId),
            and(
              ne(projects.userId, callerUserId),
              inArray(projects.id, sharedIds),
            ),
          )
        : eq(projects.tenantId, tenantId),
      isNull(projects.archivedAt),
      pattern
        ? or(
            ilike(projects.title, pattern),
            ilike(projects.description, pattern),
            ilike(projects.researchArea, pattern),
          )
        : undefined,
      options.statuses?.length
        ? inArray(enumTable.value, options.statuses)
        : undefined,
      options.roles?.length ? inArray(role, options.roles) : undefined,
    );

    const title = sql`lower(${projects.title})`;
    const sortKey = {
      project: title,
      role,
      status: sql`array_position(array[${sql.join(
        STATUS_ORDER.map((status) => sql`${status}`),
        sql`, `,
      )}]::text[], ${enumTable.value}::text)`,
      papers: sql`${paperCount}`,
      notes: sql`${noteCount}`,
      scheduled: sql`${projects.scheduledFor}`,
      due: sql`${projects.dueDate}`,
    }[options.sortBy];
    const direction = options.sortDirection === 'desc' ? sql`desc` : sql`asc`;
    const status = eq(enumTable.id, projects.statusId);

    const [data, countResult] = await Promise.all([
      db
        .select({ ...getTableColumns(projects), paperCount, noteCount })
        .from(projects)
        .leftJoin(enumTable, status)
        .where(where)
        .orderBy(
          sql`${sortKey} ${direction} nulls last`,
          asc(title),
          asc(projects.id),
        )
        .limit(limit)
        .offset(offset),
      db
        .select({
          count: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${enumTable.value} = 'Active')::int`,
        })
        .from(projects)
        .leftJoin(enumTable, status)
        .where(where),
    ]);

    return {
      data,
      totalItems: countResult[0]?.count ?? 0,
      summary: { active: countResult[0]?.active ?? 0 },
    };
  }

  async create(
    values: {
      userId: string;
      tenantId: string;
      title: string;
      description?: string;
      researchArea?: string;
      statusId?: string;
      importanceId?: string;
      scheduledFor?: string;
      dueDate?: string;
      totalBudget?: string;
      targetJournals?: string;
      displayId?: string;
    },
    ownerRoleId: string,
  ) {
    const [project] = await this.drizzle.db
      .insert(projects)
      .values(values)
      .returning();

    if (!project) {
      return undefined;
    }

    await this.drizzle.db.insert(projectCollaborators).values({
      tenantId: values.tenantId,
      projectId: project.id,
      userId: values.userId,
      roleId: ownerRoleId,
    });

    return project;
  }

  async update(
    tenantId: string,
    projectId: string,
    values: Partial<{
      title: string;
      description: string;
      researchArea: string | null;
      statusId: string;
      importanceId: string;
      scheduledFor: string | null;
      dueDate: string | null;
      totalBudget: string | null;
      targetJournals: string;
    }>,
  ) {
    const [project] = await this.drizzle.db
      .update(projects)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId)))
      .returning();
    return project;
  }

  async archive(tenantId: string, projectId: string) {
    const [project] = await this.drizzle.db
      .update(projects)
      .set({
        archivedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(projects.tenantId, tenantId), eq(projects.id, projectId)))
      .returning();
    return project;
  }

  async restore(tenantId: string, projectId: string, statusId: string | null) {
    const [project] = await this.drizzle.db
      .update(projects)
      .set({
        statusId,
        archivedAt: null,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.id, projectId),
          isNotNull(projects.archivedAt),
        ),
      )
      .returning();
    return project;
  }

  async permanentlyDelete(tenantId: string, projectId: string) {
    const [project] = await this.drizzle.db
      .delete(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.id, projectId),
          isNotNull(projects.archivedAt),
        ),
      )
      .returning();
    return project;
  }

  async archiveImpact(tenantId: string, projectId: string) {
    const [paperCount, taskCount, noteCount] = await Promise.all([
      this.drizzle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(modules)
        .where(
          and(eq(modules.tenantId, tenantId), eq(modules.projectId, projectId)),
        ),
      this.drizzle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(tasks)
        .where(
          and(eq(tasks.tenantId, tenantId), eq(tasks.projectId, projectId)),
        ),
      this.drizzle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(notes)
        .where(
          and(eq(notes.tenantId, tenantId), eq(notes.projectId, projectId)),
        ),
    ]);

    return {
      papers: paperCount[0]?.count ?? 0,
      tasks: taskCount[0]?.count ?? 0,
      notes: noteCount[0]?.count ?? 0,
    };
  }

  async moveContents(
    tenantId: string,
    sourceProjectId: string,
    destinationProjectId: string,
    callerUserId: string,
  ) {
    const sourceTasks = and(
      eq(tasks.tenantId, tenantId),
      eq(tasks.projectId, sourceProjectId),
    );
    const [otherTask] = await this.drizzle.db
      .select({ id: tasks.id })
      .from(tasks)
      .where(and(sourceTasks, ne(tasks.createdBy, callerUserId)))
      .limit(1);
    if (otherTask) {
      throw new ConflictException(
        'Only task creators can move their tasks. Choose Archive contents or ask the creators to move their tasks first.',
      );
    }

    const now = new Date();
    await this.drizzle.db
      .update(modules)
      .set({ projectId: destinationProjectId, updatedAt: now })
      .where(
        and(
          eq(modules.tenantId, tenantId),
          eq(modules.projectId, sourceProjectId),
        ),
      );
    await this.drizzle.db
      .update(tasks)
      .set({ projectId: destinationProjectId, updatedAt: now })
      .where(and(sourceTasks, eq(tasks.createdBy, callerUserId)));
    await this.drizzle.db
      .update(notes)
      .set({ projectId: destinationProjectId, updatedAt: now })
      .where(
        and(eq(notes.tenantId, tenantId), eq(notes.projectId, sourceProjectId)),
      );
  }
}
