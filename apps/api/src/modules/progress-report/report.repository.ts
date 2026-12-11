import { BadRequestException, Injectable } from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import { DrizzleService } from '../../db/drizzle.service';
import { type ReportSection, type ReportSectionId } from './report.dto';
interface Definition {
  title: string;
  description: string;
  columns: string[];
  query: SQL;
}
@Injectable()
export class ReportRepository {
  constructor(private readonly drizzle: DrizzleService) {}
  async section(
    t: string,
    u: string,
    id: ReportSectionId,
    from: string,
    to: string,
  ): Promise<ReportSection> {
    // Only selected sections execute. Values are parameterised; all identifiers below are fixed.
    const changed = (alias: SQL) =>
      sql`(timezone('Australia/Sydney',${alias}.created_at)::date BETWEEN ${from}::date AND ${to}::date OR timezone('Australia/Sydney',${alias}.updated_at)::date BETWEEN ${from}::date AND ${to}::date)`;
    const dated = (field: SQL) =>
      sql`${field} BETWEEN ${from}::date AND ${to}::date`;
    const definitions: Record<ReportSectionId, Definition> = {
      projects: {
        title: 'Projects',
        description:
          'Active, accessible projects created or last updated in the date range. Status is current, not historical.',
        columns: ['Project', 'Status', 'Created', 'Last updated'],
        query: sql`SELECT p.title AS "Project",s.value AS "Status",timezone('Australia/Sydney',p.created_at)::date::text AS "Created",timezone('Australia/Sydney',p.updated_at)::date::text AS "Last updated" FROM public.projects p LEFT JOIN public."enum" s ON s.id=p.status_id WHERE p.tenant_id=${t}::uuid AND p.archived_at IS NULL AND (p.user_id=${u}::uuid OR public.is_project_collaborator(p.id,${u}::uuid)) AND ${changed(sql`p`)} ORDER BY p.title,p.id`,
      },
      papers: {
        title: 'Papers',
        description:
          'Active, accessible papers created, last updated or moved to their current stage in the range. All status, stage and priority values are current.',
        columns: [
          'Paper',
          'Project',
          'Status',
          'Stage',
          'Priority',
          'Next action date',
        ],
        query: sql`SELECT coalesce(nullif(m.short_title,''),m.title,'Untitled paper') AS "Paper",p.title AS "Project",s.value AS "Status",stage.value AS "Stage",priority.value AS "Priority",m.due_date::text AS "Next action date" FROM public.modules m LEFT JOIN public.projects p ON p.id=m.project_id AND p.tenant_id=m.tenant_id LEFT JOIN public."enum" s ON s.id=m.status_id LEFT JOIN public."enum" stage ON stage.id=m.pipeline_stage_id LEFT JOIN public."enum" priority ON priority.id=m.priority_id WHERE m.tenant_id=${t}::uuid AND m.archived_at IS NULL AND (m.project_id IS NULL OR p.archived_at IS NULL) AND public.check_module_access(m.tenant_id,m.id,${u}::uuid) AND (${changed(sql`m`)} OR ${dated(sql`timezone('Australia/Sydney',m.pipeline_stage_changed_at)::date`)}) ORDER BY "Paper",m.id`,
      },
      tasks: {
        title: 'Tasks',
        description:
          'Your created or shared tasks created or last updated in the range. Completion date is not recorded for tasks; a current Complete status does not establish when it was completed.',
        columns: ['Task', 'Status', 'Priority', 'Due date'],
        query: sql`SELECT t.title AS "Task",s.value AS "Status",p.value AS "Priority",t.due_date::text AS "Due date" FROM public.tasks t LEFT JOIN public."enum" s ON s.id=t.status_id LEFT JOIN public."enum" p ON p.id=t.priority_id WHERE t.tenant_id=${t}::uuid AND (t.created_by=${u}::uuid OR EXISTS(SELECT 1 FROM public.task_members tm WHERE tm.task_id=t.id AND tm.tenant_id=t.tenant_id AND tm.user_id=${u}::uuid)) AND ${changed(sql`t`)} ORDER BY t.title,t.id`,
      },
      notes: {
        title: 'Notes',
        description:
          'Your created or shared notes created or last updated in the range. Note content is omitted.',
        columns: ['Note', 'Created', 'Last updated'],
        query: sql`SELECT n.title AS "Note",timezone('Australia/Sydney',n.created_at)::date::text AS "Created",timezone('Australia/Sydney',n.updated_at)::date::text AS "Last updated" FROM public.notes n WHERE n.tenant_id=${t}::uuid AND (n.created_by=${u}::uuid OR EXISTS(SELECT 1 FROM public.note_members nm WHERE nm.note_id=n.id AND nm.tenant_id=n.tenant_id AND nm.user_id=${u}::uuid)) AND ${changed(sql`n`)} ORDER BY n.title,n.id`,
      },
      submissions: {
        title: 'Journal submissions',
        description:
          'Recorded journal submission dates within the range, for accessible papers. Decision and submission status values are current.',
        columns: ['Paper', 'Journal', 'Submitted', 'Status', 'Decision date'],
        query: sql`SELECT coalesce(s.paper_title,m.title,m.short_title,'Untitled paper') AS "Paper",s.journal_name AS "Journal",s.submitted_date::text AS "Submitted",s.status AS "Status",s.decision_date::text AS "Decision date" FROM public.module_submissions s INNER JOIN public.modules m ON m.id=s.module_id AND m.tenant_id=s.tenant_id WHERE s.tenant_id=${t}::uuid AND public.check_module_access(m.tenant_id,m.id,${u}::uuid) AND ${dated(sql`s.submitted_date`)} ORDER BY s.submitted_date,s.id`,
      },
      conferences: {
        title: 'Conferences and events',
        description:
          'Accessible events overlapping the range or with a submission/preparation date in it. Undated events are included when created in the range. Intent records plans, not proof of attendance.',
        columns: [
          'Event',
          'Type',
          'Intent',
          'Start date',
          'End date',
          'Submission due',
          'Preparation date',
        ],
        query: sql`SELECT c.name AS "Event",c.event_type AS "Type",array_to_string(c.intents,', ') AS "Intent",c.start_date::text AS "Start date",c.end_date::text AS "End date",c.submission_due::text AS "Submission due",c.preparation_date::text AS "Preparation date" FROM public.conferences c WHERE c.tenant_id=${t}::uuid AND (c.owner_user_id=${u}::uuid OR public.is_conference_project_collaborator(c.id,${u}::uuid) OR public.is_conference_module_collaborator(c.id,${u}::uuid)) AND ((c.start_date<=${to}::date AND coalesce(c.end_date,c.start_date)>=${from}::date) OR ${dated(sql`c.submission_due`)} OR ${dated(sql`c.preparation_date`)} OR (c.start_date IS NULL AND c.submission_due IS NULL AND c.preparation_date IS NULL AND ${dated(sql`timezone('Australia/Sydney',c.created_at)::date`)})) ORDER BY c.name,c.id`,
      },
      funding: {
        title: 'Funding',
        description:
          'Accessible funding records created or last updated in the range, or with an application/follow-up date in it. Amount and status are recorded values, not verified awards.',
        columns: [
          'Funding body',
          'Scheme',
          'Amount',
          'Currency',
          'Status',
          'Application deadline',
          'Follow-up date',
        ],
        query: sql`SELECT f.funding_body AS "Funding body",f.scheme AS "Scheme",f.amount::text AS "Amount",f.currency AS "Currency",f.status AS "Status",f.application_deadline::text AS "Application deadline",f.follow_up_date::text AS "Follow-up date" FROM public.fundings f WHERE f.tenant_id=${t}::uuid AND (f.owner_user_id=${u}::uuid OR public.can_access_funding(f.id,${u}::uuid)) AND (${changed(sql`f`)} OR ${dated(sql`f.application_deadline`)} OR ${dated(sql`f.follow_up_date`)}) ORDER BY f.funding_body,f.id`,
      },
      hdr: {
        title: 'HDR students',
        description:
          'Your private HDR records created in the range, with a start/submission date in it, or current supervision overlapping it. Category and supervision details are current.',
        columns: [
          'Student / scholar',
          'Type',
          'Category',
          'Classification',
          'Supervision',
          'Start date',
          'Submission due',
        ],
        query: sql`SELECT h.name AS "Student / scholar",h.type AS "Type",h.category AS "Category",h.student_classification AS "Classification",h.supervision_type AS "Supervision",h.start_date::text AS "Start date",h.submission_due_date::text AS "Submission due" FROM public.hdr_people h WHERE h.tenant_id=${t}::uuid AND h.owner_user_id=${u}::uuid AND (${dated(sql`timezone('Australia/Sydney',h.created_at)::date`)} OR ${dated(sql`h.start_date`)} OR ${dated(sql`h.submission_due_date`)} OR (h.category='Current' AND h.start_date<=${to}::date AND (h.submission_due_date IS NULL OR h.submission_due_date>=${from}::date))) ORDER BY h.name,h.id`,
      },
      reviews: {
        title: 'Reviews and HDR examinations',
        description:
          'Your private records requested, due or completed in the range. Elapsed days is calendar time from request to completion, not logged working time.',
        columns: [
          'Kind',
          'Title / student',
          'Journal / university',
          'Requested',
          'Due',
          'Status',
          'Completed',
          'Elapsed days',
        ],
        query: sql`SELECT r.kind AS "Kind",coalesce(r.manuscript_title,r.student_name) AS "Title / student",coalesce(r.journal_name,r.university_name) AS "Journal / university",r.requested_on::text AS "Requested",r.due_on::text AS "Due",r.status AS "Status",timezone('Australia/Sydney',r.completed_at)::date::text AS "Completed",CASE WHEN r.requested_on IS NOT NULL AND r.completed_at IS NOT NULL THEN (timezone('Australia/Sydney',r.completed_at)::date-r.requested_on)::text END AS "Elapsed days" FROM public.academic_reviews r WHERE r.tenant_id=${t}::uuid AND r.owner_user_id=${u}::uuid AND (${dated(sql`r.requested_on`)} OR ${dated(sql`r.due_on`)} OR ${dated(sql`timezone('Australia/Sydney',r.completed_at)::date`)}) ORDER BY coalesce(r.manuscript_title,r.student_name),r.id`,
      },
      service: {
        title: 'Service',
        description:
          'Your private activities overlapping the date range. Activities with no dates are included if created in the range.',
        columns: [
          'Activity',
          'Category',
          'Organisation',
          'Role',
          'Start date',
          'End date',
        ],
        query: sql`SELECT r.name AS "Activity",r.category AS "Category",r.organisation AS "Organisation",r.role AS "Role",r.start_date::text AS "Start date",r.end_date::text AS "End date" FROM public.professional_records r WHERE r.tenant_id=${t}::uuid AND r.owner_user_id=${u}::uuid AND r.kind='service' AND ((coalesce(r.start_date,r.end_date)<=${to}::date AND (r.end_date IS NULL OR r.end_date>=${from}::date)) OR (r.start_date IS NULL AND r.end_date IS NULL AND ${dated(sql`timezone('Australia/Sydney',r.created_at)::date`)})) ORDER BY r.name,r.id`,
      },
      ethics: {
        title: 'Ethics management',
        description:
          'Your private records created in the range, expiring in it, or with a dated amendment in it. Document URLs and private notes are omitted.',
        columns: [
          'Ethics record',
          'Application or approval number/s',
          'Expiry date',
          'Amendments in range',
        ],
        query: sql`SELECT r.name AS "Ethics record",r.approval_number AS "Application or approval number/s",r.expiry_date::text AS "Expiry date",(SELECT count(*)::text FROM jsonb_array_elements(r.amendments) a WHERE a->>'date' BETWEEN ${from} AND ${to}) AS "Amendments in range" FROM public.professional_records r WHERE r.tenant_id=${t}::uuid AND r.owner_user_id=${u}::uuid AND r.kind='ethics' AND (${dated(sql`timezone('Australia/Sydney',r.created_at)::date`)} OR ${dated(sql`r.expiry_date`)} OR EXISTS(SELECT 1 FROM jsonb_array_elements(r.amendments) a WHERE a->>'date' BETWEEN ${from} AND ${to})) ORDER BY r.name,r.id`,
      },
    };
    const definition = definitions[id];
    const result = await this.drizzle.db.execute<Record<string, string | null>>(
      sql`${definition.query} LIMIT 5001`,
    );
    if (result.rows.length > 5000)
      throw new BadRequestException(
        `${definition.title} exceeds 5,000 records. Choose a smaller date range.`,
      );
    return {
      id,
      title: definition.title,
      description: definition.description,
      columns: definition.columns,
      rows: result.rows,
    };
  }
}
