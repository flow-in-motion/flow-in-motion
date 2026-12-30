import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { getRequestContext } from '../../db/request-context';
import type { ExportCollections, ExportRecord } from './data-export.types';

type WorkspaceRecord = ExportRecord & { id: string };
type WorkspaceCollection =
  | 'conferencePapers'
  | 'fundings'
  | 'fundingProjects'
  | 'fundingPapers'
  | 'fundingNotes'
  | 'fundingTasks';

@Injectable()
export class DataExportRepository {
  async readResearchData(userId: string): Promise<ExportCollections> {
    const context = getRequestContext();
    if (!context?.tx || context.userId !== userId) {
      throw new Error(
        'Data export requires an authenticated request transaction',
      );
    }

    const db = context.tx;
    const result = await db.execute<{
      collections: Omit<ExportCollections, WorkspaceCollection>;
      tenant_ids: string[];
      original_tenant_id: string | null;
    }>(sql`
      WITH
      caller AS (
        SELECT ${userId}::uuid AS id
      ),
      active_memberships AS (
        SELECT membership.tenant_id
        FROM public.tenant_memberships AS membership
        CROSS JOIN caller
        WHERE membership.user_id = caller.id
          AND membership.status = 'active'
      ),
      export_projects AS (
        SELECT project.*
        FROM public.projects AS project
        CROSS JOIN caller
        WHERE project.user_id = caller.id
          OR EXISTS (
            SELECT 1
            FROM public.project_collaborators AS collaborator
            WHERE collaborator.project_id = project.id
              AND collaborator.tenant_id = project.tenant_id
              AND collaborator.user_id = caller.id
          )
      ),
      export_papers AS (
        SELECT paper.*
        FROM public.modules AS paper
        CROSS JOIN caller
        -- The roster query expands invitation RLS for every candidate paper.
        WHERE public.check_module_access(
          paper.tenant_id, paper.id, caller.id
        )
      ),
      export_tasks AS (
        SELECT task.*
        FROM public.tasks AS task
        CROSS JOIN caller
        WHERE task.created_by = caller.id
          OR EXISTS (
            SELECT 1
            FROM public.task_members AS member
            WHERE member.task_id = task.id
              AND member.tenant_id = task.tenant_id
              AND member.user_id = caller.id
          )
      ),
      export_notes AS (
        SELECT note.*
        FROM public.notes AS note
        CROSS JOIN caller
        WHERE note.created_by = caller.id
          OR EXISTS (
            SELECT 1
            FROM public.note_members AS member
            WHERE member.note_id = note.id
              AND member.tenant_id = note.tenant_id
              AND member.user_id = caller.id
          )
      ),
      export_task_entries AS (
        SELECT entry.*
        FROM public.task_description_entries AS entry
        INNER JOIN export_tasks AS task
          ON task.id = entry.task_id
      ),
      export_note_entries AS (
        SELECT entry.*
        FROM public.note_entries AS entry
        INNER JOIN export_notes AS note
          ON note.id = entry.note_id
      ),
      export_submissions AS (
        SELECT submission.*
        FROM public.module_submissions AS submission
        INNER JOIN export_papers AS paper
          ON paper.id = submission.module_id
          AND paper.tenant_id = submission.tenant_id
      ),
      export_conferences AS (
        SELECT conference.*
        FROM public.conferences AS conference
        CROSS JOIN caller
        WHERE conference.owner_user_id = caller.id
          OR EXISTS (
            SELECT 1
            FROM public.conference_projects AS link
            INNER JOIN public.project_collaborators AS collaborator
              ON collaborator.project_id = link.project_id
              AND collaborator.tenant_id = link.tenant_id
            WHERE link.conference_id = conference.id
              AND link.tenant_id = conference.tenant_id
              AND collaborator.user_id = caller.id
          )
          OR public.is_conference_module_collaborator(
            conference.id,
            caller.id
          )
      ),
      export_conference_projects AS (
        SELECT link.*
        FROM public.conference_projects AS link
        INNER JOIN export_conferences AS conference
          ON conference.id = link.conference_id
          AND conference.tenant_id = link.tenant_id
        INNER JOIN export_projects AS project
          ON project.id = link.project_id
          AND project.tenant_id = link.tenant_id
      ),
      export_calendar_events AS (
        SELECT event.*
        FROM public.calendar_events AS event
        WHERE event.tenant_id IN (
          SELECT tenant_id FROM active_memberships
        )
      ),
      referenced_enum_ids AS (
        SELECT status_id AS id FROM export_projects
        UNION SELECT importance_id FROM export_projects
        UNION SELECT status_id FROM export_papers
        UNION SELECT priority_id FROM export_papers
        UNION SELECT pipeline_stage_id FROM export_papers
        UNION SELECT status_id FROM export_tasks
        UNION SELECT priority_id FROM export_tasks
        UNION SELECT visibility_id FROM export_tasks
        UNION SELECT visibility_id FROM export_notes
      ),
      export_reference_values AS (
        SELECT value.*
        FROM public."enum" AS value
        WHERE value.id IN (
          SELECT id FROM referenced_enum_ids WHERE id IS NOT NULL
        )
      )
      SELECT jsonb_build_object(
        'projects', COALESCE(
          (
  SELECT jsonb_agg(
    to_jsonb(row) || jsonb_build_object(
      'collaborators',
      COALESCE(
        (
          SELECT jsonb_agg(
            jsonb_build_object(
              'display_name', collaborator_user.display_name,
              'role', collaborator_role.value
            )
            ORDER BY collaborator_user.display_name, collaborator.user_id
          )
          FROM public.project_collaborators AS collaborator
          INNER JOIN public.users AS collaborator_user
            ON collaborator_user.id = collaborator.user_id
          INNER JOIN public."enum" AS collaborator_role
            ON collaborator_role.id = collaborator.role_id
          WHERE collaborator.project_id = row.id
            AND collaborator.tenant_id = row.tenant_id
            AND collaborator_role.category = 'project_role'
            AND collaborator_role.value <> 'Owner'
        ),
        '[]'::jsonb
      )
    )
    ORDER BY row.id
  )
  FROM export_projects AS row
), '[]'::jsonb
        ),
        'papers', COALESCE(
          (
  SELECT jsonb_agg(
    to_jsonb(row) || jsonb_build_object(
      'assigned_to_display_name',
      COALESCE(
        (
          SELECT assigned_user.display_name
          FROM public.users AS assigned_user
          WHERE assigned_user.id = row.assigned_to_user_id
        ),
        (
          SELECT assigned_invitation.name
          FROM public.module_invitations AS assigned_invitation
          WHERE assigned_invitation.id = row.assigned_to_invitation_id
            AND assigned_invitation.module_id = row.id
        )
      )
    )
    ORDER BY row.id
  )
  FROM export_papers AS row
), '[]'::jsonb
        ),
        'tasks', COALESCE(
          (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id)
           FROM export_tasks AS row), '[]'::jsonb
        ),
        'taskDescriptionEntries', COALESCE(
          (SELECT jsonb_agg(
             to_jsonb(row) ORDER BY row.updated_at DESC, row.id DESC
           ) FROM export_task_entries AS row), '[]'::jsonb
        ),
        'notes', COALESCE(
          (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id)
           FROM export_notes AS row), '[]'::jsonb
        ),
        'noteEntries', COALESCE(
          (SELECT jsonb_agg(
             to_jsonb(row) ORDER BY row.updated_at DESC, row.id DESC
           ) FROM export_note_entries AS row), '[]'::jsonb
        ),
        'journalSubmissions', COALESCE(
          (SELECT jsonb_agg(
             to_jsonb(row)
             ORDER BY row.submitted_date DESC, row.created_at DESC, row.id DESC
           ) FROM export_submissions AS row), '[]'::jsonb
        ),
        'conferences', COALESCE(
          (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id)
           FROM export_conferences AS row), '[]'::jsonb
        ),
        'conferenceProjects', COALESCE(
          (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id)
           FROM export_conference_projects AS row), '[]'::jsonb
        ),
        'calendarEvents', COALESCE(
          (SELECT jsonb_agg(
             to_jsonb(row) ORDER BY row.event_date, row.id
           ) FROM export_calendar_events AS row), '[]'::jsonb
        ),
        'referenceValues', COALESCE(
          (SELECT jsonb_agg(to_jsonb(row) ORDER BY row.id)
           FROM export_reference_values AS row), '[]'::jsonb
        )
      ) AS collections,
      ARRAY(
        SELECT tenant_id FROM export_projects
        UNION SELECT tenant_id FROM export_papers
        UNION SELECT tenant_id FROM public.fundings
          WHERE owner_user_id = (SELECT id FROM caller)
      ) AS tenant_ids,
      current_setting('app.current_tenant_id', true) AS original_tenant_id
    `);

    const row = result.rows[0];
    if (!row) {
      throw new Error('The data export query returned no result');
    }

    const { collections } = row;
    const scoped: Record<WorkspaceCollection, WorkspaceRecord[]> = {
      conferencePapers: [],
      fundings: [],
      fundingProjects: [],
      fundingPapers: [],
      fundingNotes: [],
      fundingTasks: [],
    };

    // Funding shared through projects or papers and conference links require tenant-scoped RLS.
    for (const tenantId of row.tenant_ids) {
      const ids = (records: ExportRecord[]) =>
        sql.param(
          records
            .filter((record) => record.tenant_id === tenantId)
            .map((record) => record.id),
        );
      const paperIds = ids(collections.papers);

      await db.execute(sql`
        SELECT set_config('app.current_tenant_id', ${tenantId}, true)
      `);

      const { rows } = await db.execute<{
        collection: WorkspaceCollection;
        record: WorkspaceRecord;
      }>(sql`
        WITH export_fundings AS (
          SELECT funding.*
          FROM public.fundings AS funding
          WHERE funding.tenant_id = ${tenantId}::uuid
            AND (funding.owner_user_id = ${userId}::uuid
              OR public.can_access_funding(funding.id, ${userId}::uuid))
        )
        SELECT 'fundings' AS collection, to_jsonb(funding) AS record
        FROM export_fundings AS funding
        UNION ALL
        SELECT 'fundingProjects', to_jsonb(link)
        FROM public.funding_projects AS link
        INNER JOIN export_fundings AS funding
          ON funding.id = link.funding_id AND funding.tenant_id = link.tenant_id
        WHERE link.project_id = ANY(${ids(collections.projects)}::uuid[])
        UNION ALL
        SELECT 'fundingPapers', to_jsonb(link)
        FROM public.funding_modules AS link
        INNER JOIN export_fundings AS funding
          ON funding.id = link.funding_id AND funding.tenant_id = link.tenant_id
        WHERE link.module_id = ANY(${paperIds}::uuid[])
        UNION ALL
        SELECT 'fundingNotes', to_jsonb(link)
        FROM public.funding_notes AS link
        INNER JOIN export_fundings AS funding
          ON funding.id = link.funding_id AND funding.tenant_id = link.tenant_id
        WHERE link.note_id = ANY(${ids(collections.notes)}::uuid[])
        UNION ALL
        SELECT 'fundingTasks', to_jsonb(link)
        FROM public.funding_tasks AS link
        INNER JOIN export_fundings AS funding
          ON funding.id = link.funding_id AND funding.tenant_id = link.tenant_id
        WHERE link.task_id = ANY(${ids(collections.tasks)}::uuid[])
        UNION ALL
        SELECT 'conferencePapers', to_jsonb(link)
        FROM public.conference_modules AS link
        WHERE link.tenant_id = ${tenantId}::uuid
          AND link.module_id = ANY(${paperIds}::uuid[])
          AND link.conference_id = ANY(${ids(collections.conferences)}::uuid[])
      `);

      for (const { collection, record } of rows) {
        scoped[collection].push(record);
      }
    }

    if (row.tenant_ids.length) {
      await db.execute(sql`
        SELECT set_config('app.current_tenant_id', ${row.original_tenant_id ?? ''}, true)
      `);
    }

    for (const records of Object.values(scoped)) {
      records.sort((a, b) => a.id.localeCompare(b.id));
    }

    return { ...collections, ...scoped };
  }
}
