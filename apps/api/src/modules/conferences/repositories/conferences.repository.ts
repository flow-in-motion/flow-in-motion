import { ConflictException, Injectable } from '@nestjs/common';
import {
  conferenceModules,
  conferenceProjects,
  conferences,
  enumTable,
  moduleCollaborators,
  modules,
  projectCollaborators,
  projects,
} from '@research-tracker/migrations';
import {
  and,
  arrayOverlaps,
  asc,
  between,
  eq,
  exists,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  desc,
  type SQL,
} from 'drizzle-orm';
import { alias, type SelectedFields } from 'drizzle-orm/pg-core';
import { searchPattern } from '../../../common/pagination';
import type { CalendarRange } from '../../../common/dto/calendar-range-query.dto';
import { DrizzleService } from '../../../db/drizzle.service';
import {
  CONFERENCE_INTENTS,
  type ConferenceEventType,
  type ConferenceIntent,
} from '../dto/create-conference.dto';
import type { ConferenceListOptions } from '../dto/list-conferences.dto';
import type {
  ConferenceSubmissionStatus,
  ConferenceSubmissionType,
} from '../dto/conference-submission.dto';

/** The details a conference owner records for one submission. */
export interface ConferenceSubmissionValues {
  submissionType?: ConferenceSubmissionType | null;
  status?: ConferenceSubmissionStatus | null;
  submissionDue?: string | null;
  /** Title as submitted; the only title for a submission with no paper or project. */
  paperTitle?: string | null;
  notes?: string | null;
}

/** The project a paper belongs to, kept apart from a submitted project. */
const paperProjects = alias(projects, 'paper_projects');
/** A project submitted in its own right. */
const submittedProjects = alias(projects, 'submitted_projects');
// Keep SQL trimming in step with the paper display title's String.trim().
const PAPER_TITLE_WHITESPACE =
  ' \t\n\r\v\f\u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff';

interface CreateConferenceValues {
  tenantId: string;
  ownerUserId: string;
  acronym: string | null;
  name: string;
  location: string | null;
  websiteUrl?: string | null;
  notes?: string | null;
  eventType?: ConferenceEventType;
  submissionDue: string | null;
  preparationDate?: string | null;
  startDate: string | null;
  endDate: string | null;
  submissionType?: string | null;
  intents: ConferenceIntent[];
}

interface UpdateConferenceValues {
  acronym?: string | null;
  name?: string;
  location?: string | null;
  websiteUrl?: string | null;
  notes?: string | null;
  eventType?: ConferenceEventType;
  submissionDue?: string | null;
  preparationDate?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  submissionType?: string | null;
  intents?: ConferenceIntent[];
}
export interface ConferencePresentationValues {
  presentedDate: string;
  presentationType: string | null;
  paperTitle: string | null;
  abstract: string | null;
  notes: string | null;
}
@Injectable()
export class ConferencesRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  /** Calendar dates only, across all visible conferences in one query. */
  async findCalendarByUser(
    tenantId: string,
    userId: string,
    range?: CalendarRange,
  ) {
    return this.drizzle.db
      .selectDistinct({
        id: conferences.id,
        name: conferences.name,
        location: conferences.location,
        submissionDue: conferences.submissionDue,
        preparationDate: conferences.preparationDate,
        startDate: conferences.startDate,
        endDate: conferences.endDate,
      })
      .from(conferences)
      .leftJoin(
        conferenceProjects,
        and(
          eq(conferenceProjects.conferenceId, conferences.id),
          eq(conferenceProjects.tenantId, tenantId),
        ),
      )
      .leftJoin(
        projectCollaborators,
        and(
          eq(projectCollaborators.projectId, conferenceProjects.projectId),
          eq(projectCollaborators.tenantId, tenantId),
          eq(projectCollaborators.userId, userId),
        ),
      )
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          or(
            eq(conferences.ownerUserId, userId),
            isNotNull(projectCollaborators.userId),
            sql<boolean>`public.is_conference_module_collaborator(${conferences.id}, ${userId}::uuid)`,
          ),
          range
            ? or(
                between(conferences.submissionDue, range.from, range.through),
                between(conferences.preparationDate, range.from, range.through),
                sql`coalesce(${conferences.startDate}, ${conferences.endDate}) <= ${range.through}
                  and coalesce(${conferences.endDate}, ${conferences.startDate}) >= ${range.from}`,
              )
            : or(
                isNotNull(conferences.submissionDue),
                isNotNull(conferences.preparationDate),
                isNotNull(conferences.startDate),
                isNotNull(conferences.endDate),
              ),
        ),
      );
  }

  /**
   * Lists conferences visible to the caller, one page at a time.
   *
   * A conference is visible when the caller owns it directly, or is a
   * collaborator on at least one project linked to the conference (project
   * owners are also stored in project_collaborators, so this covers project
   * owners and collaborators too). Conferences with no linked projects are
   * only visible to their direct owner.
   */
  async findVisiblePageByUser(
    tenantId: string,
    userId: string,
    offset: number,
    limit: number,
    search?: string,
    dashboardDate?: string,
    options?: ConferenceListOptions,
  ) {
    const pattern = search ? searchPattern(search) : undefined;
    const visibility = and(
      dashboardDate ? conferenceDashboardWindow(dashboardDate) : undefined,
      eq(conferences.tenantId, tenantId),
      or(
        eq(conferences.ownerUserId, userId),
        isNotNull(projectCollaborators.userId),
        sql<boolean>`public.is_conference_module_collaborator(${conferences.id}, ${userId}::uuid)`,
      ),
      pattern
        ? or(
            ilike(conferences.name, pattern),
            ilike(conferences.acronym, pattern),
            ilike(conferences.location, pattern),
            ilike(conferences.submissionType, pattern),
            ilike(conferences.eventType, pattern),
          )
        : undefined,
      options && this.sortedListFilters(tenantId, options),
    );
    const sortKey =
      options &&
      this.listSortKey(tenantId, options.sortBy).as('conference_sort_key');
    const direction = options?.sortDirection === 'desc' ? sql`desc` : sql`asc`;
    const order = sortKey
      ? [
          sql`${sortKey} ${direction} nulls last`,
          ...(options?.sortBy === 'submissionDue'
            ? []
            : [sql`${conferences.submissionDue} asc nulls last`]),
          asc(conferences.id),
        ]
      : [asc(conferences.submissionDue), asc(conferences.id)];

    const [rows, countResult] = await Promise.all([
      this.drizzle.db
        .selectDistinct({
          conference: conferences,
          ...(sortKey && { sortKey }),
        })
        .from(conferences)
        .leftJoin(
          conferenceProjects,
          and(
            eq(conferenceProjects.conferenceId, conferences.id),
            eq(conferenceProjects.tenantId, tenantId),
          ),
        )
        .leftJoin(
          projectCollaborators,
          and(
            eq(projectCollaborators.projectId, conferenceProjects.projectId),
            eq(projectCollaborators.tenantId, tenantId),
            eq(projectCollaborators.userId, userId),
          ),
        )
        .where(visibility)
        .orderBy(...order)
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({
          count: sql<number>`
            count(distinct ${conferences.id})::int
          `,
        })
        .from(conferences)
        .leftJoin(
          conferenceProjects,
          and(
            eq(conferenceProjects.conferenceId, conferences.id),
            eq(conferenceProjects.tenantId, tenantId),
          ),
        )
        .leftJoin(
          projectCollaborators,
          and(
            eq(projectCollaborators.projectId, conferenceProjects.projectId),
            eq(projectCollaborators.tenantId, tenantId),
            eq(projectCollaborators.userId, userId),
          ),
        )
        .where(visibility),
    ]);

    return {
      data: rows.map((row) => row.conference),
      totalItems: countResult[0]?.count ?? 0,
    };
  }

  private listSortKey(
    tenantId: string,
    sortBy: ConferenceListOptions['sortBy'],
  ) {
    switch (sortBy) {
      case 'conference':
        return sql`nullif(lower(btrim(${conferences.name})), '')`;
      case 'eventType':
        return sql`lower(coalesce(${conferences.eventType}, 'Conference'))`;
      case 'submissionDue':
        return sql`${conferences.submissionDue}`;
      case 'conferenceDates':
        return sql`coalesce(${conferences.startDate}, ${conferences.endDate})`;
      case 'type':
        return sql`nullif(lower(btrim(${conferences.submissionType})), '')`;
      case 'intent': {
        const ranks = CONFERENCE_INTENTS.map(
          (intent, index) =>
            sql`case when ${intent} = any(${conferences.intents}) then ${index + 1}::int end`,
        );
        return sql`nullif(array_remove(array[${sql.join(ranks, sql`, `)}], null), '{}'::int[])`;
      }
      case 'linkedProjects': {
        const projectLinks = this.linkedProjectRows(
          tenantId,
          eq(conferenceProjects.conferenceId, conferences.id),
          { count: sql`count(*)` },
        );
        const paperLinks = this.linkedPaperRows(
          tenantId,
          eq(conferenceModules.conferenceId, conferences.id),
          { count: sql`count(*)` },
        );
        return sql`nullif((${projectLinks}) + (${paperLinks}), 0)`;
      }
    }
  }

  private sortedListFilters(tenantId: string, options: ConferenceListOptions) {
    const namedIntents = options.intents?.filter((intent) => intent !== 'none');
    const submittedDue = conferences.submissionDue;
    const today = sql`${options.today}::date`;
    const deadlines = {
      past: sql`${submittedDue} < ${today}`,
      week: sql`${submittedDue} between ${today} and (${today} + 7)`,
      month: sql`${submittedDue} between (${today} + 8) and (${today} + 30)`,
      later: sql`${submittedDue} > (${today} + 30)`,
    };
    const search = options.pageSearch?.trim();
    return and(
      options.eventTypes?.length
        ? inArray(
            sql`coalesce(${conferences.eventType}, 'Conference')`,
            options.eventTypes,
          )
        : undefined,
      options.types?.length
        ? inArray(conferences.submissionType, options.types)
        : undefined,
      or(
        namedIntents?.length
          ? arrayOverlaps(conferences.intents, namedIntents)
          : undefined,
        options.intents?.includes('none')
          ? sql`cardinality(${conferences.intents}) = 0`
          : undefined,
      ),
      options.today
        ? or(
            ...(options.deadlines ?? []).map((deadline) => deadlines[deadline]),
          )
        : undefined,
      search ? this.pageSearch(tenantId, searchPattern(search)) : undefined,
    );
  }

  private pageSearch(tenantId: string, pattern: string) {
    const paperTitle = sql`coalesce(nullif(btrim(${modules.shortTitle}, ${PAPER_TITLE_WHITESPACE}), ''), nullif(btrim(${modules.title}, ${PAPER_TITLE_WHITESPACE}), ''), 'Untitled paper')`;
    return or(
      ilike(conferences.name, pattern),
      ilike(conferences.acronym, pattern),
      ilike(conferences.location, pattern),
      exists(
        this.linkedProjectRows(
          tenantId,
          and(
            eq(conferenceProjects.conferenceId, conferences.id),
            ilike(projects.title, pattern),
          ),
          { match: sql`1` },
        ),
      ),
      exists(
        this.linkedPaperRows(
          tenantId,
          and(
            eq(conferenceModules.conferenceId, conferences.id),
            ilike(paperTitle, pattern),
          ),
          { match: sql`1` },
        ),
      ),
    );
  }

  /**
   * Finds one conference only when the caller owns it directly, or has
   * access through one of its linked projects.
   */
  async findVisibleById(
    tenantId: string,
    conferenceId: string,
    userId: string,
  ) {
    const [row] = await this.drizzle.db
      .selectDistinct({
        conference: conferences,
      })
      .from(conferences)
      .leftJoin(
        conferenceProjects,
        and(
          eq(conferenceProjects.conferenceId, conferences.id),
          eq(conferenceProjects.tenantId, tenantId),
        ),
      )
      .leftJoin(
        projectCollaborators,
        and(
          eq(projectCollaborators.projectId, conferenceProjects.projectId),
          eq(projectCollaborators.tenantId, tenantId),
          eq(projectCollaborators.userId, userId),
        ),
      )
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          eq(conferences.id, conferenceId),
          or(
            eq(conferences.ownerUserId, userId),
            isNotNull(projectCollaborators.userId),
            sql<boolean>`public.is_conference_module_collaborator(${conferences.id}, ${userId}::uuid)`,
          ),
        ),
      );

    return row?.conference;
  }

  /**
   * Returns projects that exist inside the requested tenant.
   *
   * This is used before linking projects to a conference.
   */
  async findProjectsByIds(tenantId: string, projectIds: string[]) {
    if (projectIds.length === 0) {
      return [];
    }

    return this.drizzle.db
      .select({
        id: projects.id,
        displayId: projects.displayId,
        title: projects.title,
        tenantId: projects.tenantId,
      })
      .from(projects)
      .where(
        and(eq(projects.tenantId, tenantId), inArray(projects.id, projectIds)),
      );
  }

  /**
   * The user owns the project in the outer query: they created it, or they
   * hold its Owner role. The link picker and the save check both use this,
   * so a project offered in the picker can always be saved.
   */
  private ownsProject(tenantId: string, userId: string) {
    return or(
      eq(projects.userId, userId),
      exists(
        this.drizzle.db
          .select({ id: projectCollaborators.id })
          .from(projectCollaborators)
          .innerJoin(enumTable, eq(enumTable.id, projectCollaborators.roleId))
          .where(
            and(
              eq(projectCollaborators.projectId, projects.id),
              eq(projectCollaborators.tenantId, tenantId),
              eq(projectCollaborators.userId, userId),
              eq(enumTable.category, 'project_role'),
              eq(enumTable.value, 'Owner'),
            ),
          ),
      ),
    );
  }

  /** The user holds the Owner role on the paper in the outer query. */
  private ownsPaper(tenantId: string, userId: string) {
    return exists(
      this.drizzle.db
        .select({ id: moduleCollaborators.id })
        .from(moduleCollaborators)
        .innerJoin(enumTable, eq(enumTable.id, moduleCollaborators.roleId))
        .where(
          and(
            eq(moduleCollaborators.moduleId, modules.id),
            eq(moduleCollaborators.tenantId, tenantId),
            eq(moduleCollaborators.userId, userId),
            eq(enumTable.category, 'project_role'),
            eq(enumTable.value, 'Owner'),
          ),
        ),
    );
  }

  /** A paper can be linked by its owner or by the owner of its project. */
  private canLinkPaper(tenantId: string, userId: string) {
    return or(
      and(isNotNull(modules.projectId), this.ownsProject(tenantId, userId)),
      this.ownsPaper(tenantId, userId),
    );
  }

  /** Returns the selected active projects the user may link to a conference. */
  async findLinkableProjectIds(
    tenantId: string,
    projectIds: string[],
    userId: string,
  ) {
    if (projectIds.length === 0) {
      return [];
    }

    const rows = await this.drizzle.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(
          eq(projects.tenantId, tenantId),
          inArray(projects.id, projectIds),
          isNull(projects.archivedAt),
          this.ownsProject(tenantId, userId),
        ),
      );

    return rows.map((row) => row.id);
  }

  /** Returns the selected active papers the user may link to a conference. */
  async findLinkableModuleIds(
    tenantId: string,
    moduleIds: string[],
    userId: string,
  ) {
    if (moduleIds.length === 0) {
      return [];
    }

    const rows = await this.drizzle.db
      .select({ id: modules.id })
      .from(modules)
      .leftJoin(projects, eq(projects.id, modules.projectId))
      .where(
        and(
          eq(modules.tenantId, tenantId),
          inArray(modules.id, moduleIds),
          isNull(modules.archivedAt),
          or(isNull(modules.projectId), isNull(projects.archivedAt)),
          this.canLinkPaper(tenantId, userId),
        ),
      );

    return rows.map((row) => row.id);
  }

  /**
   * Returns papers that exist in the tenant together with their parent project
   * (null for papers without a project). Archived papers and papers under
   * archived projects are excluded.
   */
  async findModulesByIds(tenantId: string, moduleIds: string[]) {
    if (moduleIds.length === 0) {
      return [];
    }

    return this.drizzle.db
      .select({
        id: modules.id,
        projectId: modules.projectId,
      })
      .from(modules)
      .leftJoin(projects, eq(projects.id, modules.projectId))
      .where(
        and(
          eq(modules.tenantId, tenantId),
          inArray(modules.id, moduleIds),
          isNull(modules.archivedAt),
          or(isNull(modules.projectId), isNull(projects.archivedAt)),
        ),
      );
  }

  /**
   * Lists active projects and papers the user may link to a conference,
   * optionally filtered by search. Uses the same rules as the save check.
   */
  async searchOwnedLinkOptions(
    tenantId: string,
    userId: string,
    search: string,
  ) {
    const pattern = search.trim() ? searchPattern(search) : undefined;

    const [projectRows, paperRows] = await Promise.all([
      this.drizzle.db
        .select({
          id: projects.id,
          displayId: projects.displayId,
          title: projects.title,
        })
        .from(projects)
        .where(
          and(
            eq(projects.tenantId, tenantId),
            isNull(projects.archivedAt),
            this.ownsProject(tenantId, userId),
            pattern
              ? or(
                  ilike(projects.title, pattern),
                  ilike(projects.displayId, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(asc(projects.title), asc(projects.id)),
      this.drizzle.db
        .select({
          id: modules.id,
          displayId: modules.displayId,
          shortTitle: modules.shortTitle,
          title: modules.title,
          projectId: modules.projectId,
          projectTitle: projects.title,
        })
        .from(modules)
        // Papers without a project are included too.
        .leftJoin(projects, eq(projects.id, modules.projectId))
        .where(
          and(
            eq(modules.tenantId, tenantId),
            isNull(modules.archivedAt),
            or(isNull(modules.projectId), isNull(projects.archivedAt)),
            this.canLinkPaper(tenantId, userId),
            pattern
              ? or(
                  ilike(modules.shortTitle, pattern),
                  ilike(modules.title, pattern),
                  ilike(modules.displayId, pattern),
                  ilike(projects.title, pattern),
                  ilike(projects.displayId, pattern),
                )
              : undefined,
          ),
        )
        .orderBy(asc(modules.shortTitle), asc(modules.title), asc(modules.id)),
    ]);

    return [
      ...projectRows.map((project) => ({
        kind: 'project' as const,
        id: project.id,
        projectId: project.id,
        displayId: project.displayId,
        label: project.title,
        projectTitle: project.title,
      })),
      ...paperRows.map((paper) => ({
        kind: 'paper' as const,
        id: paper.id,
        projectId: paper.projectId,
        displayId: paper.displayId,
        label: paper.shortTitle || paper.title || 'Untitled paper',
        projectTitle: paper.projectTitle,
      })),
    ];
  }

  /**
   * Returns project summaries linked to a conference.
   */
  async findLinkedProjects(tenantId: string, conferenceId: string) {
    return this.drizzle.db
      .select({
        id: projects.id,
        displayId: projects.displayId,
        title: projects.title,
      })
      .from(conferenceProjects)
      .innerJoin(projects, eq(conferenceProjects.projectId, projects.id))
      .where(
        and(
          eq(conferenceProjects.tenantId, tenantId),
          eq(conferenceProjects.conferenceId, conferenceId),
          eq(projects.tenantId, tenantId),
        ),
      );
  }

  /** Returns active papers linked directly to a conference. */
  async findLinkedPapers(tenantId: string, conferenceId: string) {
    return this.drizzle.db
      .select({
        id: modules.id,
        displayId: modules.displayId,
        shortTitle: modules.shortTitle,
        title: modules.title,
        projectId: modules.projectId,
      })
      .from(conferenceModules)
      .innerJoin(modules, eq(conferenceModules.moduleId, modules.id))
      .leftJoin(projects, eq(projects.id, modules.projectId))
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(modules.tenantId, tenantId),
          isNull(modules.archivedAt),
          or(isNull(projects.id), isNull(projects.archivedAt)),
        ),
      );
  }

  /**
   * Batched version of findLinkedProjects — fetches linked projects for
   * many conferences in a single query, instead of one query per
   * conference (avoids the N+1 pattern when listing conferences).
   */
  async findLinkedProjectsForConferences(
    tenantId: string,
    conferenceIds: string[],
  ) {
    if (conferenceIds.length === 0)
      return new Map<
        string,
        { id: string; displayId: string | null; title: string }[]
      >();

    const rows = await this.linkedProjectRows(
      tenantId,
      inArray(conferenceProjects.conferenceId, conferenceIds),
      {
        conferenceId: conferenceProjects.conferenceId,
        id: projects.id,
        displayId: projects.displayId,
        title: projects.title,
      },
    );

    const byConference = new Map<
      string,
      { id: string; displayId: string | null; title: string }[]
    >();
    for (const row of rows) {
      const existing = byConference.get(row.conferenceId) ?? [];
      existing.push({ id: row.id, displayId: row.displayId, title: row.title });
      byConference.set(row.conferenceId, existing);
    }
    return byConference;
  }

  /** Batched paper-link lookup used by the paginated conference list. */
  async findLinkedPapersForConferences(
    tenantId: string,
    conferenceIds: string[],
  ) {
    type PaperSummary = {
      id: string;
      displayId: string | null;
      shortTitle: string | null;
      title: string | null;
      projectId: string | null;
    };
    const byConference = new Map<string, PaperSummary[]>();
    if (conferenceIds.length === 0) return byConference;

    const rows = await this.linkedPaperRows(
      tenantId,
      inArray(conferenceModules.conferenceId, conferenceIds),
      {
        conferenceId: conferenceModules.conferenceId,
        id: modules.id,
        displayId: modules.displayId,
        shortTitle: modules.shortTitle,
        title: modules.title,
        projectId: modules.projectId,
      },
    );

    for (const { conferenceId, ...paper } of rows) {
      byConference.set(conferenceId, [
        ...(byConference.get(conferenceId) ?? []),
        paper,
      ]);
    }
    return byConference;
  }

  private linkedProjectRows<T extends SelectedFields>(
    tenantId: string,
    conferenceScope: SQL | undefined,
    fields: T,
  ) {
    const query = this.drizzle.db.select(fields).from(conferenceProjects);
    query.innerJoin(projects, eq(conferenceProjects.projectId, projects.id));
    return query.where(
      and(
        eq(conferenceProjects.tenantId, tenantId),
        conferenceScope,
        eq(projects.tenantId, tenantId),
      ),
    );
  }

  private linkedPaperRows<T extends SelectedFields>(
    tenantId: string,
    conferenceScope: SQL | undefined,
    fields: T,
  ) {
    const query = this.drizzle.db.select(fields).from(conferenceModules);
    query.innerJoin(modules, eq(conferenceModules.moduleId, modules.id));
    query.leftJoin(projects, eq(projects.id, modules.projectId));
    return query.where(
      and(
        eq(conferenceModules.tenantId, tenantId),
        conferenceScope,
        eq(modules.tenantId, tenantId),
        isNull(modules.archivedAt),
        or(isNull(projects.id), isNull(projects.archivedAt)),
      ),
    );
  }

  /**
   * Creates the conference and all project links in one transaction.
   */
  async create(
    values: CreateConferenceValues,
    projectIds: string[],
    moduleIds: string[],
  ) {
    const [conference] = await this.drizzle.db
      .insert(conferences)
      .values(values)
      .returning();

    if (!conference) {
      return undefined;
    }

    if (projectIds.length > 0) {
      await this.drizzle.db.insert(conferenceProjects).values(
        projectIds.map((projectId) => ({
          tenantId: values.tenantId,
          conferenceId: conference.id,
          projectId,
        })),
      );
    }

    if (moduleIds.length > 0) {
      await this.drizzle.db.insert(conferenceModules).values(
        moduleIds.map((moduleId) => ({
          tenantId: values.tenantId,
          conferenceId: conference.id,
          moduleId,
        })),
      );
    }

    return conference;
  }

  /**
   * Updates conference metadata.
   *
   * When projectIds is supplied, all existing project links are replaced
   * inside the same transaction.
   */
  async update(
    tenantId: string,
    conferenceId: string,
    values: UpdateConferenceValues,
    projectIds?: string[],
    moduleIds?: string[],
  ) {
    const [conference] = await this.drizzle.db
      .update(conferences)
      .set({
        ...values,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          eq(conferences.id, conferenceId),
        ),
      )
      .returning();

    if (!conference) {
      return undefined;
    }

    if (projectIds !== undefined) {
      await this.drizzle.db
        .delete(conferenceProjects)
        .where(
          and(
            eq(conferenceProjects.tenantId, tenantId),
            eq(conferenceProjects.conferenceId, conferenceId),
          ),
        );

      if (projectIds.length > 0) {
        await this.drizzle.db.insert(conferenceProjects).values(
          projectIds.map((projectId) => ({
            tenantId,
            conferenceId,
            projectId,
          })),
        );
      }
    }

    if (moduleIds !== undefined) {
      const requestedModuleIds = [...new Set(moduleIds)];
      const requestedIds = new Set(requestedModuleIds);

      const existingLinks = await this.drizzle.db
        .select({
          moduleId: conferenceModules.moduleId,
          presentedDate: conferenceModules.presentedDate,
          presentationType: conferenceModules.presentationType,
          paperTitle: conferenceModules.paperTitle,
          abstract: conferenceModules.abstract,
          notes: conferenceModules.notes,
        })
        .from(conferenceModules)
        .where(
          and(
            eq(conferenceModules.tenantId, tenantId),
            eq(conferenceModules.conferenceId, conferenceId),
            // Only paper links are managed here. Project and typed
            // submissions have no paper and must not be treated as removed.
            isNotNull(conferenceModules.moduleId),
          ),
        )
        .for('update')
        .then((links) =>
          links.flatMap(({ moduleId, ...link }) =>
            moduleId ? [{ ...link, moduleId }] : [],
          ),
        );

      const removedLinks = existingLinks.filter(
        (link) => !requestedIds.has(link.moduleId),
      );

      const removesPresentationDetails = removedLinks.some((link) =>
        [
          link.presentedDate,
          link.presentationType,
          link.paperTitle,
          link.abstract,
          link.notes,
        ].some((value) => value !== null),
      );

      if (removesPresentationDetails) {
        throw new ConflictException(
          'This paper has conference presentation details. Clear its presentation details before unlinking it.',
        );
      }

      const removedModuleIds = removedLinks.map((link) => link.moduleId);

      if (removedModuleIds.length > 0) {
        await this.drizzle.db
          .delete(conferenceModules)
          .where(
            and(
              eq(conferenceModules.tenantId, tenantId),
              eq(conferenceModules.conferenceId, conferenceId),
              inArray(conferenceModules.moduleId, removedModuleIds),
            ),
          );
      }

      const existingIds = new Set(existingLinks.map((link) => link.moduleId));

      const addedModuleIds = requestedModuleIds.filter(
        (moduleId) => !existingIds.has(moduleId),
      );

      if (addedModuleIds.length > 0) {
        await this.drizzle.db
          .insert(conferenceModules)
          .values(
            addedModuleIds.map((moduleId) => ({
              tenantId,
              conferenceId,
              moduleId,
            })),
          )
          .onConflictDoNothing({
            target: [
              conferenceModules.conferenceId,
              conferenceModules.moduleId,
            ],
          });
      }
    }

    return conference;
  }

  /**
   * Deletes the conference.
   *
   * Conference project and paper links are deleted automatically because
   * their conference foreign keys use ON DELETE CASCADE.
   */
  async remove(tenantId: string, conferenceId: string) {
    const [conference] = await this.drizzle.db
      .delete(conferences)
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          eq(conferences.id, conferenceId),
        ),
      )
      .returning();

    return conference;
  }
  /** Presentation history for an accessible paper, newest first. */
  /**
   * Every submission to a conference: papers, projects and typed entries.
   * Submissions whose paper or project is in the bin are left out.
   */
  async findSubmissions(tenantId: string, conferenceId: string) {
    return this.drizzle.db
      .select({
        id: conferenceModules.id,
        moduleId: conferenceModules.moduleId,
        projectId: conferenceModules.projectId,
        paperDisplayId: modules.displayId,
        paperShortTitle: modules.shortTitle,
        paperTitle: modules.title,
        projectDisplayId: submittedProjects.displayId,
        projectTitle: submittedProjects.title,
        titleAsSubmitted: conferenceModules.paperTitle,
        submissionType: conferenceModules.submissionType,
        status: conferenceModules.status,
        submissionDue: conferenceModules.submissionDue,
        presentedDate: conferenceModules.presentedDate,
        notes: conferenceModules.notes,
      })
      .from(conferenceModules)
      .leftJoin(modules, eq(modules.id, conferenceModules.moduleId))
      .leftJoin(paperProjects, eq(paperProjects.id, modules.projectId))
      .leftJoin(
        submittedProjects,
        eq(submittedProjects.id, conferenceModules.projectId),
      )
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          or(
            isNull(conferenceModules.moduleId),
            and(
              isNull(modules.archivedAt),
              or(isNull(paperProjects.id), isNull(paperProjects.archivedAt)),
            ),
          ),
          or(
            isNull(conferenceModules.projectId),
            isNull(submittedProjects.archivedAt),
          ),
        ),
      )
      .orderBy(asc(conferenceModules.createdAt), asc(conferenceModules.id));
  }

  /**
   * Active submissions for many conferences at once. Include completed and
   * inherited-deadline rows so the service can distinguish pending deadlines
   * from dates whose submissions have already been sent in.
   */
  async findSubmissionsForConferences(
    tenantId: string,
    conferenceIds: string[],
  ) {
    if (conferenceIds.length === 0) return [];

    return this.drizzle.db
      .select({
        conferenceId: conferenceModules.conferenceId,
        id: conferenceModules.id,
        moduleId: conferenceModules.moduleId,
        projectId: conferenceModules.projectId,
        paperDisplayId: modules.displayId,
        paperShortTitle: modules.shortTitle,
        paperTitle: modules.title,
        projectDisplayId: submittedProjects.displayId,
        projectTitle: submittedProjects.title,
        titleAsSubmitted: conferenceModules.paperTitle,
        submissionType: conferenceModules.submissionType,
        status: conferenceModules.status,
        submissionDue: conferenceModules.submissionDue,
        presentedDate: conferenceModules.presentedDate,
        notes: conferenceModules.notes,
      })
      .from(conferenceModules)
      .leftJoin(modules, eq(modules.id, conferenceModules.moduleId))
      .leftJoin(paperProjects, eq(paperProjects.id, modules.projectId))
      .leftJoin(
        submittedProjects,
        eq(submittedProjects.id, conferenceModules.projectId),
      )
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          inArray(conferenceModules.conferenceId, conferenceIds),
          or(
            isNull(conferenceModules.moduleId),
            and(
              isNull(modules.archivedAt),
              or(isNull(paperProjects.id), isNull(paperProjects.archivedAt)),
            ),
          ),
          or(
            isNull(conferenceModules.projectId),
            isNull(submittedProjects.archivedAt),
          ),
        ),
      )
      .orderBy(asc(conferenceModules.submissionDue), asc(conferenceModules.id));
  }

  /** One submission, locked for a change. */
  async findSubmissionForUpdate(
    tenantId: string,
    conferenceId: string,
    submissionId: string,
  ) {
    const [submission] = await this.drizzle.db
      .select()
      .from(conferenceModules)
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(conferenceModules.id, submissionId),
        ),
      )
      .for('update');

    return submission;
  }

  /**
   * Adds a submission. Returns undefined when the paper is already a
   * submission for this conference.
   */
  async insertSubmission(
    tenantId: string,
    conferenceId: string,
    subject: { moduleId?: string | null; projectId?: string | null },
    values: ConferenceSubmissionValues,
  ) {
    const [submission] = await this.drizzle.db
      .insert(conferenceModules)
      .values({
        tenantId,
        conferenceId,
        moduleId: subject.moduleId ?? null,
        projectId: subject.projectId ?? null,
        ...values,
      })
      .onConflictDoNothing()
      .returning();

    return submission;
  }

  async updateSubmission(
    tenantId: string,
    conferenceId: string,
    submissionId: string,
    values: ConferenceSubmissionValues,
  ) {
    const [submission] = await this.drizzle.db
      .update(conferenceModules)
      .set(values)
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(conferenceModules.id, submissionId),
        ),
      )
      .returning();

    return submission;
  }

  async deleteSubmission(
    tenantId: string,
    conferenceId: string,
    submissionId: string,
  ) {
    const [submission] = await this.drizzle.db
      .delete(conferenceModules)
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(conferenceModules.id, submissionId),
        ),
      )
      .returning();

    return submission;
  }

  /** A paper's submissions to conferences, newest first. */
  async findSubmissionsByModule(tenantId: string, moduleId: string) {
    return this.drizzle.db
      .select({
        id: conferenceModules.id,
        ownerUserId: conferences.ownerUserId,
        conferenceId: conferences.id,
        conferenceName: conferences.name,
        acronym: conferences.acronym,
        submissionType: conferenceModules.submissionType,
        status: conferenceModules.status,
        submissionDue: sql<
          string | null
        >`coalesce(${conferenceModules.submissionDue}, ${conferences.submissionDue})`,
        presentedDate: conferenceModules.presentedDate,
      })
      .from(conferenceModules)
      .innerJoin(
        conferences,
        and(
          eq(conferences.id, conferenceModules.conferenceId),
          eq(conferences.tenantId, conferenceModules.tenantId),
        ),
      )
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.moduleId, moduleId),
        ),
      )
      .orderBy(
        desc(conferenceModules.createdAt),
        asc(conferences.name),
        asc(conferenceModules.id),
      );
  }

  async findPresentationsByModule(tenantId: string, moduleId: string) {
    return this.drizzle.db
      .select({
        id: conferenceModules.id,
        conferenceId: conferences.id,
        conferenceName: conferences.name,
        acronym: conferences.acronym,
        location: conferences.location,
        ownerUserId: conferences.ownerUserId,
        presentedDate: conferenceModules.presentedDate,
        presentationType: conferenceModules.presentationType,
        paperTitle: conferenceModules.paperTitle,
        abstract: conferenceModules.abstract,
        notes: conferenceModules.notes,
      })
      .from(conferenceModules)
      .innerJoin(
        conferences,
        and(
          eq(conferences.id, conferenceModules.conferenceId),
          eq(conferences.tenantId, conferenceModules.tenantId),
        ),
      )
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.moduleId, moduleId),
          isNotNull(conferenceModules.presentedDate),
        ),
      )
      .orderBy(
        desc(conferenceModules.presentedDate),
        asc(conferences.name),
        asc(conferenceModules.id),
      );
  }

  /** All conferences owned by the caller, without first-page restrictions. */
  async findOwnedConferenceOptions(tenantId: string, callerUserId: string) {
    return this.drizzle.db
      .select({
        id: conferences.id,
        name: conferences.name,
        acronym: conferences.acronym,
        location: conferences.location,
        startDate: conferences.startDate,
        endDate: conferences.endDate,
      })
      .from(conferences)
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          eq(conferences.ownerUserId, callerUserId),
        ),
      )
      .orderBy(asc(conferences.name), asc(conferences.id));
  }

  /**
   * Serialize presentation edits with normal conference edits.
   * Call this before checking or changing its paper links.
   */
  async lockOwnedConference(
    tenantId: string,
    conferenceId: string,
    callerUserId: string,
  ) {
    const [conference] = await this.drizzle.db
      .select({ id: conferences.id })
      .from(conferences)
      .where(
        and(
          eq(conferences.tenantId, tenantId),
          eq(conferences.id, conferenceId),
          eq(conferences.ownerUserId, callerUserId),
        ),
      )
      .for('update');

    return conference;
  }

  async findConferencePaperLink(
    tenantId: string,
    conferenceId: string,
    moduleId: string,
  ) {
    const [link] = await this.drizzle.db
      .select()
      .from(conferenceModules)
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(conferenceModules.moduleId, moduleId),
        ),
      )
      .for('update');

    return link;
  }

  /**
   * Reuse an existing planned link, or create the paper/conference link.
   * The service must validate ownership and lock the conference first.
   */
  async saveConferencePresentation(
    tenantId: string,
    conferenceId: string,
    moduleId: string,
    values: ConferencePresentationValues,
  ) {
    const [link] = await this.drizzle.db
      .insert(conferenceModules)
      .values({
        tenantId,
        conferenceId,
        moduleId,
        ...values,
      })
      .onConflictDoUpdate({
        target: [conferenceModules.conferenceId, conferenceModules.moduleId],
        set: values,
        setWhere: eq(conferenceModules.tenantId, tenantId),
      })
      .returning();

    return link;
  }

  /** Remove presentation details while preserving the conference/paper link. */
  async clearConferencePresentation(
    tenantId: string,
    conferenceId: string,
    moduleId: string,
  ) {
    const [link] = await this.drizzle.db
      .update(conferenceModules)
      .set({
        presentedDate: null,
        presentationType: null,
        paperTitle: null,
        abstract: null,
        notes: null,
      })
      .where(
        and(
          eq(conferenceModules.tenantId, tenantId),
          eq(conferenceModules.conferenceId, conferenceId),
          eq(conferenceModules.moduleId, moduleId),
        ),
      )
      .returning();

    return link;
  }
}

/** Date window is applied before pagination, inside the existing visibility filter. */
export function conferenceDashboardWindow(today: string) {
  const eventStart = sql`coalesce(${conferences.startDate}, ${conferences.endDate})`;
  const eventEnd = sql`coalesce(${conferences.endDate}, ${conferences.startDate})`;
  const withinYear = (date: unknown) =>
    sql`${date} between ${today}::date and (${today}::date + interval '1 year')`;
  return or(
    and(
      sql`${eventEnd} >= ${today}::date`,
      sql`${eventStart} <= (${today}::date + interval '1 year')`,
    ),
    and(
      isNull(conferences.startDate),
      isNull(conferences.endDate),
      or(
        withinYear(conferences.submissionDue),
        withinYear(conferences.preparationDate),
        exists(sql`(select 1 from ${conferenceModules}
          where ${conferenceModules.conferenceId} = ${conferences.id}
            and ${conferenceModules.tenantId} = ${conferences.tenantId}
            and (${conferenceModules.status} is null or ${conferenceModules.status} = 'Planning')
            and ${withinYear(conferenceModules.submissionDue)})`),
      ),
    ),
  );
}
