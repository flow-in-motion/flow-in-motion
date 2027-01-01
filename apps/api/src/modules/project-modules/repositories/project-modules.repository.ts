import { searchPattern } from '../../../common/pagination';
import { ConflictException, Injectable } from '@nestjs/common';
import {
  conferences,
  enumTable,
  moduleCollaborators,
  moduleInvitations,
  moduleSubmissions,
  modules,
  projectCollaborators,
  projects,
  tasks,
  users,
  taskTimeEntries,
} from '@research-tracker/migrations';
import {
  and,
  asc,
  count,
  desc,
  eq,
  exists,
  getTableColumns,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  not,
  or,
  sql,
} from 'drizzle-orm';
import { DrizzleService } from '../../../db/drizzle.service';
import type {
  ModuleSortField,
  SortDirection,
} from '../dto/list-modules-query.dto';
import type { CurrentlyWithType } from '../dto/create-module.dto';
import { paperListAccess } from './paper-list-access';

export const UNASSIGNED_STAGE_FILTER = 'Unassigned';
import {
  ACTIVE_SUBMISSION_STAGES,
  ACTIVE_SUBMISSION_STATUSES,
} from '../active-paper-submission';

/**
 * A paper's position among the stages its own workspace shows, as a
 * percentage. 0 means no stage, or one that workspace hides. Matches
 * buildPaperProgressByStage in the web app. Resolved by value, because a paper
 * can still point at a global stage after its workspace customises the order.
 */
const stageProgress = sql<number>`coalesce((
  select round(100.0 * shown.position / shown.total)
  from (
    select stage.value,
      row_number() over (order by stage.sort_order) as position,
      count(*) over () as total
    from "enum" stage
    where stage.category = 'module_pipeline_stage'
      and not stage.hidden
      and (stage.tenant_id = "modules"."tenant_id" or (
        stage.tenant_id is null and not exists (
          select 1 from "enum" own
          where own.tenant_id = "modules"."tenant_id"
            and own.category = 'module_pipeline_stage'
        )
      ))
  ) shown
  where shown.value = (
    select assigned.value from "enum" assigned
    where assigned.id = "modules"."pipeline_stage_id"
  )
), 0)::int`;

@Injectable()
export class ProjectModulesRepository {
  constructor(private readonly drizzle: DrizzleService) {}
  async isProjectOwner(
    tenantId: string,
    projectId: string,
    callerUserId: string,
  ): Promise<boolean> {
    const [project] = await this.drizzle.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          eq(projects.id, projectId),
          eq(projects.userId, callerUserId),
        ),
      )
      .limit(1);

    return Boolean(project);
  }

  /** Saved time logged directly on papers, excluding linked tasks. */
  async totalsForPapers(
    moduleIds: string[],
    userId: string,
  ): Promise<Map<string, { totalSeconds: number; mySeconds: number }>> {
    const totals = new Map<
      string,
      { totalSeconds: number; mySeconds: number }
    >();
    const ids = [...new Set(moduleIds)];

    if (ids.length === 0) return totals;

    const rows = await this.drizzle.db
      .select({
        moduleId: taskTimeEntries.moduleId,
        totalSeconds: sql<number>`
            COALESCE(sum(${taskTimeEntries.durationSeconds}), 0)::int
          `,
        mySeconds: sql<number>`
            COALESCE(
              sum(${taskTimeEntries.durationSeconds})
                FILTER (WHERE ${taskTimeEntries.userId} = ${userId}),
              0
            )::int
          `,
      })
      .from(taskTimeEntries)
      .where(inArray(taskTimeEntries.moduleId, ids))
      .groupBy(taskTimeEntries.moduleId);

    for (const row of rows) {
      if (row.moduleId === null) continue;

      totals.set(row.moduleId, {
        totalSeconds: Number(row.totalSeconds),
        mySeconds: Number(row.mySeconds),
      });
    }

    return totals;
  }

  /**
   * Fetches the latest submission for each already-authorized paper.
   * Match both paper and tenant to keep submission linkage consistent.
   */
  async findLatestSubmissionsForModules(moduleIds: string[]) {
    if (moduleIds.length === 0) return [];

    return this.drizzle.db
      .selectDistinctOn([moduleSubmissions.moduleId], {
        moduleId: moduleSubmissions.moduleId,
        journalName: moduleSubmissions.journalName,
        status: moduleSubmissions.status,
      })
      .from(moduleSubmissions)
      .innerJoin(
        modules,
        and(
          eq(modules.id, moduleSubmissions.moduleId),
          eq(modules.tenantId, moduleSubmissions.tenantId),
        ),
      )
      .where(inArray(modules.id, moduleIds))
      .orderBy(
        asc(moduleSubmissions.moduleId),
        desc(moduleSubmissions.submittedDate),
        desc(moduleSubmissions.createdAt),
        desc(moduleSubmissions.id),
      );
  }

  async findRememberedVenueValues(tenantId: string, callerUserId: string) {
    const ownsPaper = exists(
      this.drizzle.db
        .select({ id: moduleCollaborators.id })
        .from(moduleCollaborators)
        .innerJoin(enumTable, eq(enumTable.id, moduleCollaborators.roleId))
        .where(
          and(
            eq(moduleCollaborators.tenantId, tenantId),
            eq(moduleCollaborators.moduleId, modules.id),
            eq(moduleCollaborators.userId, callerUserId),
            eq(enumTable.category, 'project_role'),
            eq(enumTable.value, 'Owner'),
          ),
        ),
    );

    const [paperValues, projectValues, conferenceValues] = await Promise.all([
      this.drizzle.db
        .select({
          targetJournal: modules.targetJournal,
          backupJournal: modules.backupJournal,
          targetConference: modules.targetConference,
          backupConference: modules.backupConference,
        })
        .from(modules)
        .where(and(eq(modules.tenantId, tenantId), ownsPaper)),
      this.drizzle.db
        .select({ targetJournals: projects.targetJournals })
        .from(projects)
        .where(
          and(
            eq(projects.tenantId, tenantId),
            eq(projects.userId, callerUserId),
          ),
        ),
      this.drizzle.db
        .select({ acronym: conferences.acronym, name: conferences.name })
        .from(conferences)
        .where(
          and(
            eq(conferences.tenantId, tenantId),
            eq(conferences.ownerUserId, callerUserId),
          ),
        ),
    ]);

    return { paperValues, projectValues, conferenceValues };
  }

  async findCurrentlyWithCollaborators(tenantId: string, callerUserId: string) {
    const visibilityCondition = or(
      exists(
        this.drizzle.db
          .select({ id: moduleCollaborators.id })
          .from(moduleCollaborators)
          .where(
            and(
              eq(moduleCollaborators.tenantId, modules.tenantId),
              eq(moduleCollaborators.moduleId, modules.id),
              eq(moduleCollaborators.userId, callerUserId),
            ),
          ),
      ),
      exists(
        this.drizzle.db
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.tenantId, modules.tenantId),
              eq(projects.id, modules.projectId),
              eq(projects.userId, callerUserId),
            ),
          ),
      ),
    );

    const activePaperCondition = and(
      eq(modules.tenantId, tenantId),
      isNull(modules.archivedAt),
      sql<boolean>`public.paper_parent_active(${modules.id})`,
      visibilityCondition,
    );

    const [registered, invited, caller] = await Promise.all([
      this.drizzle.db
        .selectDistinct({
          userId: users.id,
          email: users.email,
          displayName: users.displayName,
          affiliation: users.institution,
        })
        .from(modules)
        .innerJoin(
          moduleCollaborators,
          eq(moduleCollaborators.moduleId, modules.id),
        )
        .innerJoin(enumTable, eq(enumTable.id, moduleCollaborators.roleId))
        .innerJoin(users, eq(users.id, moduleCollaborators.userId))
        .where(
          and(
            activePaperCondition,
            eq(enumTable.category, 'project_role'),
            ne(enumTable.value, 'Owner'),
          ),
        ),
      this.drizzle.db
        .selectDistinct({
          invitationId: moduleInvitations.id,
          email: moduleInvitations.email,
          displayName: moduleInvitations.name,
          affiliation: moduleInvitations.affiliation,
        })
        .from(modules)
        .innerJoin(
          moduleInvitations,
          eq(moduleInvitations.moduleId, modules.id),
        )
        .where(activePaperCondition),
      this.drizzle.db
        .select({ email: users.email })
        .from(users)
        .where(eq(users.id, callerUserId))
        .limit(1),
    ]);

    return {
      registered,
      invited,
      callerEmail: caller[0]?.email ?? null,
    };
  }

  async findInvitationById(moduleId: string, invitationId: string) {
    const [invitation] = await this.drizzle.db
      .select({ id: moduleInvitations.id })
      .from(moduleInvitations)
      .where(
        and(
          eq(moduleInvitations.moduleId, moduleId),
          eq(moduleInvitations.id, invitationId),
        ),
      );
    return invitation;
  }

  async findById(tenantId: string, moduleId: string) {
    const [module] = await this.drizzle.db
      .select()
      .from(modules)
      .where(
        and(
          eq(modules.tenantId, tenantId),
          eq(modules.id, moduleId),
          isNull(modules.archivedAt),
          sql<boolean>`public.paper_parent_active(${modules.id})`,
        ),
      );
    return module;
  }

  async findByIdGlobal(moduleId: string) {
    const [module] = await this.drizzle.db
      .select()
      .from(modules)
      .where(
        and(
          eq(modules.id, moduleId),
          isNull(modules.archivedAt),
          sql<boolean>`public.paper_parent_active(${modules.id})`,
        ),
      );
    return module;
  }

  async parentActive(moduleId: string) {
    const result = await this.drizzle.db.execute(
      sql`SELECT public.paper_parent_active(${moduleId}::uuid) AS active`,
    );
    return result.rows[0]?.active === true;
  }

  async findArchivedById(tenantId: string, moduleId: string) {
    const [module] = await this.drizzle.db
      .select()
      .from(modules)
      .where(
        and(
          eq(modules.tenantId, tenantId),
          eq(modules.id, moduleId),
          isNotNull(modules.archivedAt),
        ),
      );
    return module;
  }

  async findArchivedByTenant(tenantId: string, callerUserId: string) {
    return this.drizzle.db
      .select()
      .from(modules)
      .where(
        and(
          eq(modules.tenantId, tenantId),
          isNotNull(modules.archivedAt),
          sql<boolean>`public.paper_parent_active(${modules.id})`,
          exists(
            this.drizzle.db
              .select({ id: moduleCollaborators.id })
              .from(moduleCollaborators)
              .innerJoin(
                enumTable,
                eq(enumTable.id, moduleCollaborators.roleId),
              )
              .where(
                and(
                  eq(moduleCollaborators.tenantId, tenantId),
                  eq(moduleCollaborators.moduleId, modules.id),
                  eq(moduleCollaborators.userId, callerUserId),
                  eq(enumTable.category, 'project_role'),
                  eq(enumTable.value, 'Owner'),
                ),
              ),
          ),
        ),
      )
      .orderBy(desc(modules.archivedAt), desc(modules.id));
  }

  /** A parent title from this workspace, or from a project the caller can open. */
  private projectTitleAccess(tenantId: string, callerUserId: string) {
    return or(
      eq(projects.tenantId, tenantId),
      eq(projects.userId, callerUserId),
      exists(
        this.drizzle.db
          .select({ id: projectCollaborators.id })
          .from(projectCollaborators)
          .where(
            and(
              eq(projectCollaborators.tenantId, projects.tenantId),
              eq(projectCollaborators.projectId, projects.id),
              eq(projectCollaborators.userId, callerUserId),
            ),
          ),
      ),
    );
  }

  private paperSortExpression(
    sortBy: ModuleSortField,
    projectAccess?: ReturnType<typeof or>,
    sharedCallerUserId?: string,
  ) {
    switch (sortBy) {
      case 'project':
        return sql`(
          select lower(nullif(btrim(${projects.title}), ''))
          from ${projects}
          where ${projects.id} = ${modules.projectId}
            and ${projects.tenantId} = ${modules.tenantId}
            and ${projects.archivedAt} is null${projectAccess ? sql` and ${projectAccess}` : sql``}
        )`;
      case 'status':
        return sql`case (select ${enumTable.value} from ${enumTable}
          where ${enumTable.id} = ${modules.statusId})
          when 'Proposed' then 0 when 'Active' then 1 when 'Review' then 1
          when 'Stalled' then 2 when 'Complete' then 3 when 'Parked' then 4
          when 'Closed' then 5 end`;
      case 'priority':
        return sql`case (select ${enumTable.value} from ${enumTable}
          where ${enumTable.id} = ${modules.priorityId})
          when 'Critical' then 0 when 'High' then 1
          when 'Medium' then 2 when 'Low' then 3 end`;
      case 'stage':
        return sql`(select lower(nullif(btrim(${enumTable.value}), ''))
          from ${enumTable} where ${enumTable.id} = ${modules.pipelineStageId})`;
      case 'submittedTo':
        // Choose the latest submission before checking whether it is active.
        return sql`(
          select case when ${inArray(moduleSubmissions.status, [...ACTIVE_SUBMISSION_STATUSES])}
            then lower(nullif(btrim(${moduleSubmissions.journalName}), '')) end
          from ${moduleSubmissions}
          where ${moduleSubmissions.moduleId} = ${modules.id}
            and ${moduleSubmissions.tenantId} = ${modules.tenantId}
            and exists (
              select 1 from ${enumTable} where ${enumTable.id} = ${modules.pipelineStageId}
                and ${inArray(enumTable.value, [...ACTIVE_SUBMISSION_STAGES])}
            )
          order by ${moduleSubmissions.submittedDate} desc,
            ${moduleSubmissions.createdAt} desc, ${moduleSubmissions.id} desc
          limit 1
        )`;
      case 'logged':
        return sql`coalesce((select sum(${taskTimeEntries.durationSeconds})
          from ${taskTimeEntries} where ${taskTimeEntries.moduleId} = ${modules.id}), 0)`;
      case 'due':
        return modules.dueDate;
      case 'currentlyWith':
        return sql`lower(nullif(btrim(case
          when ${modules.currentlyWithType} = 'journal' then 'Journal'
          when ${modules.currentlyWithType} = 'friendly_reviewer' then 'Friendly reviewer'
          when ${modules.currentlyWithType} = 'me'${sharedCallerUserId ? sql` and coalesce(${modules.assignedToUserId}, ${sharedCallerUserId}) = ${sharedCallerUserId}` : sql``} then 'Me'
          when ${modules.assignedToUserId} is not null or ${modules.assignedToInvitationId} is not null
            then coalesce(${users.displayName}, ${moduleInvitations.name}, 'Collaborator/Coauthor')
          when ${modules.currentlyWithType} = 'collaborator' then 'Collaborator/Author'
          when ${modules.currentlyWithType} = 'others' then 'Others'
          end), ''))`;
      default:
        return undefined;
    }
  }

  /** Pass the caller when the rows can come from other workspaces. */
  async findActiveProjectTitles(
    tenantId: string,
    projectIds: string[],
    sharedCallerUserId?: string,
  ) {
    const ids = [...new Set(projectIds)];
    if (!ids.length) return new Map<string, string>();
    const rows = await this.drizzle.db
      .select({ id: projects.id, title: projects.title })
      .from(projects)
      .where(
        and(
          sharedCallerUserId
            ? this.projectTitleAccess(tenantId, sharedCallerUserId)
            : eq(projects.tenantId, tenantId),
          isNull(projects.archivedAt),
          inArray(projects.id, ids),
        ),
      );
    return new Map(rows.map(({ id, title }) => [id, title]));
  }

  async findVisibleActiveByTenant(
    tenantId: string,
    callerUserId: string,
    offset: number,
    limit: number,
    projectId?: string,
    search?: string,
    sortBy: ModuleSortField = 'dateAdded',
    sortDirection: SortDirection = 'desc',
    statuses?: string[],
    stages?: string[],
    currentlyWithTypes?: CurrentlyWithType[],
    currentlyWithUserIds?: string[],
    currentlyWithInvitationIds?: string[],
    visibleStageValues: string[] = [],
    searchJournals = false,
    includeShared = false,
  ) {
    const inWorkspace = eq(modules.tenantId, tenantId);
    // Other workspaces contribute only papers the caller was explicitly added
    // to. Looked up first, so the list never scans those workspaces.
    const sharedIds = includeShared
      ? (
          await this.drizzle.db
            .select({ id: moduleCollaborators.moduleId })
            .from(moduleCollaborators)
            .where(eq(moduleCollaborators.userId, callerUserId))
        ).map((row) => row.id)
      : [];
    const sharedWithCaller = and(
      inArray(modules.id, sharedIds),
      sql`${modules.createdBy} is distinct from ${callerUserId}`,
    );
    // In a shared paper, "me" can be someone else.
    const heldByCaller = or(
      ne(modules.currentlyWithType, 'me'),
      isNull(modules.assignedToUserId),
      eq(modules.assignedToUserId, callerUserId),
    );
    const projectAccess = includeShared
      ? this.projectTitleAccess(tenantId, callerUserId)
      : undefined;
    const latestSubmissionStatus = this.drizzle.db
      .select({ status: moduleSubmissions.status })
      .from(moduleSubmissions)
      .where(
        and(
          eq(moduleSubmissions.tenantId, modules.tenantId),
          eq(moduleSubmissions.moduleId, modules.id),
        ),
      )
      .orderBy(
        desc(moduleSubmissions.submittedDate),
        desc(moduleSubmissions.createdAt),
        desc(moduleSubmissions.id),
      )
      .limit(1);
    const conditions = [
      sharedIds.length ? or(inWorkspace, sharedWithCaller) : inWorkspace,
      isNull(modules.archivedAt),
      sql<boolean>`public.paper_parent_active(${modules.id})`,
      paperListAccess(this.drizzle.db, callerUserId),
    ];

    if (projectId) {
      conditions.push(eq(modules.projectId, projectId));
    }
    if (search) {
      const pattern = searchPattern(search);
      conditions.push(
        or(
          ilike(modules.shortTitle, pattern),
          ilike(modules.title, pattern),
          ilike(modules.description, pattern),
          ilike(modules.abstract, pattern),
          ...(searchJournals
            ? [
                ilike(modules.targetJournal, pattern),
                ilike(modules.backupJournal, pattern),
                exists(
                  this.drizzle.db
                    .select({ id: moduleSubmissions.id })
                    .from(moduleSubmissions)
                    .where(
                      and(
                        eq(moduleSubmissions.tenantId, modules.tenantId),
                        eq(moduleSubmissions.moduleId, modules.id),
                        ilike(moduleSubmissions.journalName, pattern),
                      ),
                    ),
                ),
              ]
            : []),
          exists(
            this.drizzle.db
              .select({ id: projects.id })
              .from(projects)
              .where(
                and(
                  eq(projects.id, modules.projectId),
                  ilike(projects.title, pattern),
                  projectAccess,
                ),
              ),
          ),
        ),
      );
    }
    if (statuses?.length) {
      conditions.push(
        exists(
          this.drizzle.db
            .select({ id: enumTable.id })
            .from(enumTable)
            .where(
              and(
                eq(enumTable.id, modules.statusId),
                inArray(enumTable.category, ['project_status', 'paper_status']),
                inArray(enumTable.value, statuses),
              ),
            ),
        ),
      );
    }
    if (stages?.length) {
      const namedStages = stages.filter(
        (stage) => stage !== UNASSIGNED_STAGE_FILTER,
      );
      const stageIs = (values: string[]) =>
        exists(
          this.drizzle.db
            .select({ id: enumTable.id })
            .from(enumTable)
            .where(
              and(
                eq(enumTable.id, modules.pipelineStageId),
                eq(enumTable.category, 'module_pipeline_stage'),
                inArray(enumTable.value, values),
              ),
            ),
        );
      // Like the dashboard pipeline: no stage, or a stage the workspace no
      // longer shows (hidden or not in its stage list), counts as Unassigned.
      // With every stage hidden, every paper is Unassigned.
      const unassigned = includeShared
        ? sql`${stageProgress} = 0`
        : visibleStageValues.length
          ? or(
              isNull(modules.pipelineStageId),
              not(stageIs(visibleStageValues)),
            )
          : sql`true`;
      const stageConditions = [
        ...(namedStages.length ? [stageIs(namedStages)] : []),
        ...(stages.includes(UNASSIGNED_STAGE_FILTER) ? [unassigned] : []),
      ];
      conditions.push(or(...stageConditions));
    }
    const collaboratorAssigneeFilters = [
      ...(currentlyWithUserIds?.length
        ? [inArray(modules.assignedToUserId, currentlyWithUserIds)]
        : []),
      ...(currentlyWithInvitationIds?.length
        ? [inArray(modules.assignedToInvitationId, currentlyWithInvitationIds)]
        : []),
    ];
    const selectedCollaborators = collaboratorAssigneeFilters.length
      ? and(
          eq(modules.currentlyWithType, 'collaborator'),
          or(...collaboratorAssigneeFilters),
        )
      : undefined;

    const selectedTypes = currentlyWithTypes?.length
      ? and(
          inArray(modules.currentlyWithType, currentlyWithTypes),
          includeShared ? heldByCaller : undefined,
        )
      : undefined;
    if (selectedTypes && selectedCollaborators) {
      conditions.push(or(selectedTypes, selectedCollaborators));
    } else if (selectedTypes) {
      conditions.push(selectedTypes);
    } else if (selectedCollaborators) {
      conditions.push(selectedCollaborators);
    }

    const whereCondition = and(...conditions);
    const direction = sortDirection === 'asc' ? asc : desc;
    const paperTitle = sql<string>`lower(coalesce(nullif(btrim(${modules.shortTitle}), ''), nullif(btrim(${modules.title}), ''), 'Untitled paper'))`;
    const orderBy =
      sortBy === 'alphabetical'
        ? [
            direction(paperTitle),
            direction(modules.createdAt),
            direction(modules.id),
          ]
        : sortBy === 'progress'
          ? [
              direction(stageProgress),
              direction(modules.createdAt),
              direction(modules.id),
            ]
          : [direction(modules.createdAt), direction(modules.id)];
    const sortExpression = this.paperSortExpression(
      sortBy,
      projectAccess,
      includeShared ? callerUserId : undefined,
    );
    const order = sortExpression
      ? [
          sql`${sortExpression} ${sortDirection === 'asc' ? sql`asc` : sql`desc`} nulls last`,
          desc(modules.createdAt),
          desc(modules.id),
        ]
      : orderBy;

    const [data, countResult] = await Promise.all([
      this.drizzle.db
        .select({
          ...getTableColumns(modules),
          assignedToDisplayName: sql<
            string | null
          >`coalesce(${users.displayName}, ${moduleInvitations.name})`,
          ...(includeShared ? { stageProgress } : {}),
        })
        .from(modules)
        .leftJoin(users, eq(users.id, modules.assignedToUserId))
        .leftJoin(
          moduleInvitations,
          eq(moduleInvitations.id, modules.assignedToInvitationId),
        )
        .where(whereCondition)
        .orderBy(...order)
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`count(*)::int`,
          active: sql<number>`count(*) filter (where ${modules.statusId} in (select ${enumTable.id} from ${enumTable} where ${enumTable.category} = 'project_status' and ${enumTable.value} = 'Active'))::int`,
          review: sql<number>`count(*) filter (where ${modules.pipelineStageId} in (select ${enumTable.id} from ${enumTable} where ${enumTable.category} = 'module_pipeline_stage' and ${enumTable.value} = 'Submitted, Under Review'${includeShared ? sql`` : sql` and (${enumTable.tenantId} is null or ${enumTable.tenantId} = ${tenantId})`}))::int`,
          rr: sql<number>`count(*) filter (where (${latestSubmissionStatus}) = 'Revision requested')::int`,
        })
        .from(modules)
        .where(whereCondition),
    ]);

    return {
      data,
      totalItems: countResult[0]?.count ?? 0,
      summary: {
        active: countResult[0]?.active ?? 0,
        review: countResult[0]?.review ?? 0,
        rr: countResult[0]?.rr ?? 0,
      },
    };
  }

  async findAccessiblePageByUser(
    callerUserId: string,
    offset: number,
    limit: number,
  ) {
    const visibilityCondition = or(
      exists(
        this.drizzle.db
          .select({ id: moduleCollaborators.id })
          .from(moduleCollaborators)
          .where(
            and(
              eq(moduleCollaborators.tenantId, modules.tenantId),
              eq(moduleCollaborators.moduleId, modules.id),
              eq(moduleCollaborators.userId, callerUserId),
            ),
          ),
      ),
      exists(
        this.drizzle.db
          .select({ id: projects.id })
          .from(projects)
          .where(
            and(
              eq(projects.tenantId, modules.tenantId),
              eq(projects.id, modules.projectId),
              eq(projects.userId, callerUserId),
            ),
          ),
      ),
    );

    const whereCondition = and(
      isNull(modules.archivedAt),
      sql<boolean>`public.paper_parent_active(${modules.id})`,
      visibilityCondition,
    );

    const [data, countResult] = await Promise.all([
      this.drizzle.db
        .select()
        .from(modules)
        .where(whereCondition)
        .orderBy(desc(modules.createdAt), desc(modules.id))
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(modules)
        .where(whereCondition),
    ]);

    return {
      data,
      totalItems: countResult[0]?.count ?? 0,
    };
  }

  async create(values: {
    projectId?: string;
    tenantId: string;
    createdBy: string;
    shortTitle: string;
    title?: string;
    description?: string;
    abstract?: string;
    targetJournal?: string;
    backupJournal?: string;
    targetConference?: string;
    backupConference?: string;
    statusId?: string;
    priorityId?: string;
    pipelineStageId?: string;
    pipelineStageChangedAt?: Date;
    assignedToUserId?: string | null;
    assignedToInvitationId?: string | null;
    currentlyWithType?: string;
    dueDate?: string;
    displayId?: string;
  }) {
    const [module] = await this.drizzle.db
      .insert(modules)
      .values(values)
      .returning();
    return module;
  }

  /**
   * Pre-context access check for guards. Nest guards execute before the
   * request interceptor establishes app.current_user_id, so ordinary module
   * queries are intentionally hidden by RLS at this point.
   */
  async checkAccessForGuard(
    tenantId: string,
    moduleId: string,
    userId: string,
  ) {
    const result = await this.drizzle.db.execute(
      sql`SELECT check_module_access(${tenantId}::uuid, ${moduleId}::uuid, ${userId}::uuid) AS allowed`,
    );
    return result.rows[0]?.allowed === true;
  }

  async update(
    tenantId: string,
    moduleId: string,
    values: Partial<{
      shortTitle: string;
      title: string;
      description: string;
      abstract: string;
      targetJournal: string;
      backupJournal: string;
      targetConference: string;
      backupConference: string;
      projectId: string | null;
      statusId: string;
      priorityId: string;
      pipelineStageId: string;
      pipelineStageChangedAt: Date;
      assignedToUserId: string | null;
      assignedToInvitationId: string | null;
      currentlyWithType: string | null;
      workingDate: string | null;
      plannedHours: string | null;
      manuscriptUrl: string | null;
      dataUrl: string | null;
      otherFilesUrl: string | null;
      journalPublishers: { journalName: string; publisher: string }[];
      dueDate: string | null;
    }>,
  ) {
    const [module] = await this.drizzle.db
      .update(modules)
      .set({ ...values, updatedAt: new Date() })
      .where(and(eq(modules.tenantId, tenantId), eq(modules.id, moduleId)))
      .returning();
    return module;
  }
  async findArchiveDestinations(
    tenantId: string,
    sourceModuleId: string,
    callerUserId: string,
  ) {
    return this.drizzle.db
      .select({
        id: modules.id,
        shortTitle: modules.shortTitle,
        title: modules.title,
        displayId: modules.displayId,
      })
      .from(modules)
      .innerJoin(
        moduleCollaborators,
        and(
          eq(moduleCollaborators.moduleId, modules.id),
          eq(moduleCollaborators.tenantId, modules.tenantId),
        ),
      )
      .innerJoin(enumTable, eq(enumTable.id, moduleCollaborators.roleId))
      .where(
        and(
          eq(modules.tenantId, tenantId),
          ne(modules.id, sourceModuleId),
          isNull(modules.archivedAt),
          eq(moduleCollaborators.userId, callerUserId),
          eq(enumTable.category, 'project_role'),
          eq(enumTable.value, 'Owner'),
          sql<boolean>`public.paper_parent_active(${modules.id})`,
        ),
      )
      .orderBy(asc(modules.shortTitle), asc(modules.title), asc(modules.id));
  }

  async archiveImpact(tenantId: string, moduleId: string) {
    const result = await this.drizzle.db.execute<{
      impact: { tasks: number; notes: number };
    }>(sql`
      SELECT internal.paper_archive_operation(
        ${tenantId}::uuid,
        ${moduleId}::uuid,
        'impact'::text,
        NULL::uuid
      ) AS impact
    `);

    const row = result.rows[0];
    if (!row) {
      throw new Error('The paper archive impact query returned no result');
    }

    return row.impact;
  }

  async archive(
    tenantId: string,
    moduleId: string,
    move?: { destinationModuleId: string; callerUserId: string },
  ) {
    if (move) {
      // The archive function can move tasks the caller cannot see. Lock the
      // papers in its order before comparing the total with the caller's tasks.
      await this.drizzle.db
        .select({ id: modules.id })
        .from(modules)
        .where(
          and(
            eq(modules.tenantId, tenantId),
            inArray(modules.id, [moduleId, move.destinationModuleId]),
          ),
        )
        .orderBy(modules.id)
        .for('update');
      const { tasks: total } = await this.archiveImpact(tenantId, moduleId);
      const [owned] = await this.drizzle.db
        .select({ tasks: count() })
        .from(tasks)
        .where(
          and(
            eq(tasks.tenantId, tenantId),
            eq(tasks.moduleId, moduleId),
            eq(tasks.createdBy, move.callerUserId),
          ),
        );
      if (!owned || total !== owned.tasks) {
        throw new ConflictException(
          'Only task creators can move their tasks. Choose Archive contents or ask the creators to move their tasks first.',
        );
      }
    }
    const mode = move ? 'move_contents' : 'archive_contents';

    await this.drizzle.db.execute(sql`
      SELECT internal.paper_archive_operation(
        ${tenantId}::uuid,
        ${moduleId}::uuid,
        ${mode}::text,
        ${move?.destinationModuleId ?? null}::uuid
      )
    `);

    return this.findArchivedById(tenantId, moduleId);
  }

  async restore(tenantId: string, moduleId: string, statusId: string | null) {
    const [module] = await this.drizzle.db
      .update(modules)
      .set({ statusId, archivedAt: null, updatedAt: new Date() })
      .where(
        and(
          eq(modules.tenantId, tenantId),
          eq(modules.id, moduleId),
          isNotNull(modules.archivedAt),
        ),
      )
      .returning();
    return module;
  }

  async permanentlyDelete(tenantId: string, moduleId: string) {
    const [module] = await this.drizzle.db
      .delete(modules)
      .where(
        and(
          eq(modules.tenantId, tenantId),
          eq(modules.id, moduleId),
          isNotNull(modules.archivedAt),
        ),
      )
      .returning();
    return module;
  }
}
