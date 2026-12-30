import { Injectable } from '@nestjs/common';
import {
  academicReviews,
  calendarEvents,
  conferenceModules,
  conferences,
  hdrPeople,
  moduleSubmissions,
  modules,
  professionalRecords,
  projects,
} from '@research-tracker/migrations';
import { alias } from 'drizzle-orm/pg-core';
import {
  and,
  asc,
  between,
  eq,
  isNotNull,
  isNull,
  or,
  sql,
  type SQLWrapper,
} from 'drizzle-orm';
import type { CalendarRange } from '../../../common/dto/calendar-range-query.dto';
import { DrizzleService } from '../../../db/drizzle.service';

interface CreateCalendarEventValues {
  tenantId: string;
  createdBy: string;
  title: string;
  eventDate: string;
}

interface UpdateCalendarEventValues {
  title?: string;
  eventDate?: string;
}

@Injectable()
export class CalendarEventsRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  /**
   * Lists every calendar event in the tenant, one page at a time.
   *
   * Calendar events have no per-record visibility rules — every tenant
   * member can see every event, the same way "General" tasks and notes work.
   */
  async findPageByTenant(
    tenantId: string,
    offset: number,
    limit: number,
    range?: CalendarRange,
  ) {
    const visible = and(
      eq(calendarEvents.tenantId, tenantId),
      range && between(calendarEvents.eventDate, range.from, range.through),
    );
    const [data, countResult] = await Promise.all([
      this.drizzle.db
        .select()
        .from(calendarEvents)
        .where(visible)
        .orderBy(asc(calendarEvents.eventDate), asc(calendarEvents.id))
        .limit(limit)
        .offset(offset),

      this.drizzle.db
        .select({ count: sql<number>`count(*)::int` })
        .from(calendarEvents)
        .where(visible),
    ]);

    return {
      data,
      totalItems: countResult[0]?.count ?? 0,
    };
  }

  // Return just dates and labels. The private registers must stay owner-only,
  // even when their linked projects or papers have other collaborators.
  async findMilestones(
    tenantId: string,
    userId: string,
    range?: CalendarRange,
  ) {
    const dated = (date: SQLWrapper) =>
      range ? between(date, range.from, range.through) : isNotNull(date);
    const amendmentDate = dated(sql`amendment ->> 'date'`);
    const paperProject = alias(projects, 'paper_project');
    const visiblePaper = and(
      eq(modules.tenantId, tenantId),
      isNull(modules.archivedAt),
      or(
        isNull(modules.projectId),
        and(
          eq(paperProject.tenantId, tenantId),
          isNull(paperProject.archivedAt),
        ),
      ),
      sql<boolean>`public.check_module_access(${modules.tenantId}, ${modules.id}, ${userId}::uuid)`,
    );
    const [supervision, registers, requests, journals, submissions] =
      await Promise.all([
        this.drizzle.db
          .select({
            id: hdrPeople.id,
            name: hdrPeople.name,
            startDate: hdrPeople.startDate,
            submissionDueDate: hdrPeople.submissionDueDate,
          })
          .from(hdrPeople)
          .where(
            and(
              eq(hdrPeople.tenantId, tenantId),
              eq(hdrPeople.ownerUserId, userId),
              or(
                dated(hdrPeople.startDate),
                dated(hdrPeople.submissionDueDate),
              ),
            ),
          ),
        this.drizzle.db
          .select({
            id: professionalRecords.id,
            kind: professionalRecords.kind,
            name: professionalRecords.name,
            startDate: professionalRecords.startDate,
            endDate: professionalRecords.endDate,
            applicationDate: professionalRecords.applicationDate,
            expiryDate: professionalRecords.expiryDate,
            amendments: sql<{ name: string; date: string }[]>`(
              select coalesce(jsonb_agg(jsonb_build_object(
                'name', amendment ->> 'name', 'date', amendment ->> 'date'
              )), '[]'::jsonb)
              from jsonb_array_elements(${professionalRecords.amendments}) amendment
              where ${amendmentDate}
            )`,
          })
          .from(professionalRecords)
          .where(
            and(
              eq(professionalRecords.tenantId, tenantId),
              eq(professionalRecords.ownerUserId, userId),
              or(
                dated(professionalRecords.startDate),
                dated(professionalRecords.endDate),
                dated(professionalRecords.applicationDate),
                dated(professionalRecords.expiryDate),
                range
                  ? sql`exists (select 1 from jsonb_array_elements(${professionalRecords.amendments}) amendment where ${amendmentDate})`
                  : sql`jsonb_array_length(${professionalRecords.amendments}) > 0`,
              ),
            ),
          ),
        this.drizzle.db
          .select({
            id: academicReviews.id,
            kind: academicReviews.kind,
            title: sql<string>`coalesce(${academicReviews.manuscriptTitle}, ${academicReviews.studentName})`,
            requestedOn: academicReviews.requestedOn,
          })
          .from(academicReviews)
          .where(
            and(
              eq(academicReviews.tenantId, tenantId),
              eq(academicReviews.ownerUserId, userId),
              dated(academicReviews.requestedOn),
            ),
          ),
        // Submission and parent rows retain the database's caller-scoped RLS.
        this.drizzle.db
          .select({
            id: moduleSubmissions.id,
            moduleId: moduleSubmissions.moduleId,
            journal: moduleSubmissions.journalName,
            submittedDate: moduleSubmissions.submittedDate,
            decisionDate: moduleSubmissions.decisionDate,
          })
          .from(moduleSubmissions)
          .innerJoin(modules, eq(modules.id, moduleSubmissions.moduleId))
          .leftJoin(paperProject, eq(paperProject.id, modules.projectId))
          .where(
            and(
              eq(moduleSubmissions.tenantId, tenantId),
              visiblePaper,
              range &&
                or(
                  dated(moduleSubmissions.submittedDate),
                  dated(moduleSubmissions.decisionDate),
                ),
            ),
          ),
        this.drizzle.db
          .select({
            id: conferenceModules.id,
            conferenceId: conferences.id,
            conference: conferences.name,
            title: sql<string>`coalesce(nullif(trim(${modules.shortTitle}), ''),
              ${modules.title}, ${projects.title}, ${conferenceModules.paperTitle}, 'Submission')`,
            submissionDue: conferenceModules.submissionDue,
            presentedDate: conferenceModules.presentedDate,
          })
          .from(conferenceModules)
          .innerJoin(
            conferences,
            eq(conferences.id, conferenceModules.conferenceId),
          )
          .leftJoin(modules, eq(modules.id, conferenceModules.moduleId))
          .leftJoin(paperProject, eq(paperProject.id, modules.projectId))
          .leftJoin(projects, eq(projects.id, conferenceModules.projectId))
          .where(
            and(
              eq(conferenceModules.tenantId, tenantId),
              eq(conferences.tenantId, tenantId),
              or(
                eq(conferences.ownerUserId, userId),
                sql<boolean>`public.is_conference_project_collaborator(${conferences.id}, ${userId}::uuid)`,
                sql<boolean>`public.is_conference_module_collaborator(${conferences.id}, ${userId}::uuid)`,
              ),
              or(isNull(conferenceModules.moduleId), visiblePaper),
              or(
                isNull(conferenceModules.projectId),
                and(
                  eq(projects.tenantId, tenantId),
                  isNull(projects.archivedAt),
                  or(
                    eq(projects.userId, userId),
                    sql<boolean>`public.is_project_collaborator(${projects.id}, ${userId}::uuid)`,
                  ),
                ),
              ),
              or(
                dated(conferenceModules.submissionDue),
                dated(conferenceModules.presentedDate),
              ),
            ),
          ),
      ]);
    return { supervision, registers, requests, journals, submissions };
  }

  async findById(tenantId: string, eventId: string) {
    const [event] = await this.drizzle.db
      .select()
      .from(calendarEvents)
      .where(
        and(
          eq(calendarEvents.tenantId, tenantId),
          eq(calendarEvents.id, eventId),
        ),
      );

    return event;
  }

  async create(values: CreateCalendarEventValues) {
    const [event] = await this.drizzle.db
      .insert(calendarEvents)
      .values(values)
      .returning();

    return event;
  }

  async update(
    tenantId: string,
    eventId: string,
    values: UpdateCalendarEventValues,
  ) {
    const [event] = await this.drizzle.db
      .update(calendarEvents)
      .set({
        ...values,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(calendarEvents.tenantId, tenantId),
          eq(calendarEvents.id, eventId),
        ),
      )
      .returning();

    return event;
  }

  async remove(tenantId: string, eventId: string) {
    const [event] = await this.drizzle.db
      .delete(calendarEvents)
      .where(
        and(
          eq(calendarEvents.tenantId, tenantId),
          eq(calendarEvents.id, eventId),
        ),
      )
      .returning();

    return event;
  }
}
