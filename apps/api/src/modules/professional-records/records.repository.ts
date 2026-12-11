import { Injectable } from '@nestjs/common';
import {
  professionalRecords,
  professionalRecordProjects,
  professionalRecordPapers,
  modules,
  projects,
} from '@research-tracker/migrations';
import { and, asc, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import { DrizzleService } from '../../db/drizzle.service';
import { searchPattern } from '../../common/pagination';
import { RecordKind } from './record.dto';
type Values = typeof professionalRecords.$inferInsert;
export type RecordValues = Partial<
  Omit<
    Values,
    'id' | 'tenantId' | 'ownerUserId' | 'kind' | 'createdAt' | 'updatedAt'
  >
>;
@Injectable()
export class RecordsRepository {
  constructor(private readonly drizzle: DrizzleService) {}
  private owned(tenantId: string, userId: string) {
    return and(
      eq(professionalRecords.tenantId, tenantId),
      eq(professionalRecords.ownerUserId, userId),
    );
  }
  private visibleProject(tenantId: string, userId: string) {
    return and(
      eq(projects.tenantId, tenantId),
      isNull(projects.archivedAt),
      or(
        eq(projects.userId, userId),
        sql<boolean>`public.is_project_collaborator(${projects.id}, ${userId}::uuid)`,
      ),
    );
  }

  private visiblePaper(tenantId: string, userId: string) {
    return and(
      eq(modules.tenantId, tenantId),
      isNull(modules.archivedAt),
      sql<boolean>`(${modules.projectId} IS NULL OR EXISTS (
        SELECT 1 FROM public.projects p WHERE p.id = ${modules.projectId}
          AND p.tenant_id = ${modules.tenantId} AND p.archived_at IS NULL
      ))`,
      sql<boolean>`public.check_module_access(${modules.tenantId}, ${modules.id}, ${userId}::uuid)`,
    );
  }

  async page(
    tenant: string,
    user: string,
    kind: RecordKind,
    search: string | undefined,
    page: number,
    size: number,
  ) {
    const pattern = search?.trim() ? searchPattern(search.trim()) : null;
    const where = and(
      this.owned(tenant, user),
      eq(professionalRecords.kind, kind),
      pattern
        ? or(
            ilike(professionalRecords.name, pattern),
            ilike(professionalRecords.organisation, pattern),
            ilike(professionalRecords.category, pattern),
            ilike(professionalRecords.approvalNumber, pattern),
          )
        : undefined,
    );
    const [count] = await this.drizzle.db
      .select({ totalItems: sql<number>`count(*)::int` })
      .from(professionalRecords)
      .where(where);
    const totalItems = count?.totalItems ?? 0;
    const safePage = Math.min(page, Math.max(1, Math.ceil(totalItems / size)));
    // Keep long notes and amendment documents out of list responses.
    const data = await this.drizzle.db
      .select({
        id: professionalRecords.id,
        kind: professionalRecords.kind,
        name: professionalRecords.name,
        category: professionalRecords.category,
        organisation: professionalRecords.organisation,
        role: professionalRecords.role,
        startDate: professionalRecords.startDate,
        endDate: professionalRecords.endDate,
        approvalNumber: professionalRecords.approvalNumber,
        applicationDate: professionalRecords.applicationDate,
        dataSharingStatus: professionalRecords.dataSharingStatus,
        expiryDate: professionalRecords.expiryDate,
        createdAt: professionalRecords.createdAt,
        updatedAt: professionalRecords.updatedAt,
      })
      .from(professionalRecords)
      .where(where)
      .orderBy(asc(professionalRecords.name), asc(professionalRecords.id))
      .limit(size)
      .offset((safePage - 1) * size);
    return { data, totalItems, page: safePage };
  }
  async findOwned(tenant: string, user: string, kind: RecordKind, id: string) {
    const [row] = await this.drizzle.db
      .select()
      .from(professionalRecords)
      .where(
        and(
          this.owned(tenant, user),
          eq(professionalRecords.kind, kind),
          eq(professionalRecords.id, id),
        ),
      );
    return row;
  }
  async validProjects(tenantId: string, userId: string, ids: string[]) {
    if (!ids.length) return [];
    return this.drizzle.db
      .select({ id: projects.id })
      .from(projects)
      .where(
        and(this.visibleProject(tenantId, userId), inArray(projects.id, ids)),
      );
  }

  async validPapers(tenantId: string, userId: string, ids: string[]) {
    if (!ids.length) return [];
    return this.drizzle.db
      .select({ id: modules.id })
      .from(modules)
      .where(
        and(this.visiblePaper(tenantId, userId), inArray(modules.id, ids)),
      );
  }

  async links(tenantId: string, userId: string, recordIds: string[]) {
    if (!recordIds.length) return { projects: [], papers: [] };
    const [projectRows, paperRows] = await Promise.all([
      this.drizzle.db
        .select({
          recordId: professionalRecordProjects.recordId,
          id: projects.id,
          title: projects.title,
        })
        .from(professionalRecordProjects)
        .innerJoin(
          projects,
          eq(projects.id, professionalRecordProjects.projectId),
        )
        .innerJoin(
          professionalRecords,
          eq(professionalRecords.id, professionalRecordProjects.recordId),
        )
        .where(
          and(
            this.owned(tenantId, userId),
            eq(professionalRecordProjects.tenantId, tenantId),
            inArray(professionalRecordProjects.recordId, recordIds),
            this.visibleProject(tenantId, userId),
          ),
        )
        .orderBy(asc(projects.title)),
      this.drizzle.db
        .select({
          recordId: professionalRecordPapers.recordId,
          id: modules.id,
          title: modules.title,
          shortTitle: modules.shortTitle,
          displayId: modules.displayId,
        })
        .from(professionalRecordPapers)
        .innerJoin(modules, eq(modules.id, professionalRecordPapers.paperId))
        .innerJoin(
          professionalRecords,
          eq(professionalRecords.id, professionalRecordPapers.recordId),
        )
        .where(
          and(
            this.owned(tenantId, userId),
            eq(professionalRecordPapers.tenantId, tenantId),
            inArray(professionalRecordPapers.recordId, recordIds),
            this.visiblePaper(tenantId, userId),
          ),
        )
        .orderBy(asc(modules.title)),
    ]);
    return { projects: projectRows, papers: paperRows };
  }

  async create(
    tenantId: string,
    ownerUserId: string,
    kind: RecordKind,
    values: RecordValues,
    projectIds: string[],
    paperIds: string[],
  ) {
    const [row] = await this.drizzle.db
      .insert(professionalRecords)
      .values({ ...values, name: values.name!, tenantId, ownerUserId, kind })
      .returning();
    if (!row) throw new Error('Record could not be created');
    await this.replaceLinks(tenantId, row.id, projectIds, paperIds);
    return row;
  }
  async update(
    tenantId: string,
    user: string,
    kind: RecordKind,
    id: string,
    values: RecordValues,
    projectIds?: string[],
    paperIds?: string[],
  ) {
    const [row] = await this.drizzle.db
      .update(professionalRecords)
      .set({ ...values, updatedAt: new Date() })
      .where(
        and(
          this.owned(tenantId, user),
          eq(professionalRecords.kind, kind),
          eq(professionalRecords.id, id),
        ),
      )
      .returning();
    if (row) await this.replaceLinks(tenantId, id, projectIds, paperIds);
    return row;
  }
  private async replaceLinks(
    tenantId: string,
    recordId: string,
    projectIds?: string[],
    paperIds?: string[],
  ) {
    // The authenticated request transaction makes parent/link changes atomic.
    if (projectIds !== undefined) {
      await this.drizzle.db
        .delete(professionalRecordProjects)
        .where(
          and(
            eq(professionalRecordProjects.tenantId, tenantId),
            eq(professionalRecordProjects.recordId, recordId),
          ),
        );
      if (projectIds.length)
        await this.drizzle.db
          .insert(professionalRecordProjects)
          .values(
            projectIds.map((projectId) => ({ tenantId, recordId, projectId })),
          );
    }
    if (paperIds !== undefined) {
      await this.drizzle.db
        .delete(professionalRecordPapers)
        .where(
          and(
            eq(professionalRecordPapers.tenantId, tenantId),
            eq(professionalRecordPapers.recordId, recordId),
          ),
        );
      if (paperIds.length)
        await this.drizzle.db
          .insert(professionalRecordPapers)
          .values(paperIds.map((paperId) => ({ tenantId, recordId, paperId })));
    }
  }
  async remove(tenant: string, user: string, kind: RecordKind, id: string) {
    const [row] = await this.drizzle.db
      .delete(professionalRecords)
      .where(
        and(
          this.owned(tenant, user),
          eq(professionalRecords.kind, kind),
          eq(professionalRecords.id, id),
        ),
      )
      .returning({ id: professionalRecords.id });
    return row;
  }
}
