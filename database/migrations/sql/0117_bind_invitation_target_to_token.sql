-- Only a current invitation may disclose a title. Tenant resolution for
-- membership writes additionally requires the signed-in recipient.
CREATE FUNCTION public.resolve_invitation_target(kind text, token_hash text)
RETURNS TABLE (tenant_id uuid, title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH candidates AS (
    SELECT i.email, i.expires_at, p.title,
      public.find_project_tenant_for_invitation(p.id) AS target_tenant
    FROM public.project_invitations i
    JOIN public.projects p ON p.id = i.project_id
    WHERE kind = 'project' AND i.token = token_hash AND i.status = 'pending'
    UNION ALL
    SELECT i.email, i.expires_at,
      COALESCE(NULLIF(btrim(m.short_title), ''), NULLIF(btrim(m.title), ''), 'Untitled paper'),
      public.find_module_tenant_for_invitation(m.id)
    FROM public.module_invitations i
    JOIN public.modules m ON m.id = i.module_id
    WHERE kind = 'module' AND i.token = token_hash AND i.status = 'pending'
    UNION ALL
    SELECT i.email, i.expires_at, t.title, public.find_task_tenant_for_invitation(t.id)
    FROM public.task_invitations i
    JOIN public.tasks t ON t.id = i.task_id
    JOIN public."enum" e ON e.id = t.visibility_id
    WHERE kind = 'task' AND i.token = token_hash AND i.status = 'pending'
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
    UNION ALL
    SELECT i.email, i.expires_at, n.title, public.find_note_tenant_for_invitation(n.id)
    FROM public.note_invitations i
    JOIN public.notes n ON n.id = i.note_id
    JOIN public."enum" e ON e.id = n.visibility_id
    WHERE kind = 'note' AND i.token = token_hash AND i.status = 'pending'
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
  )
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND u.status = 'active' AND lower(u.email) = lower(c.email)
  ) THEN c.target_tenant END, c.title
  FROM candidates c
  WHERE c.target_tenant IS NOT NULL AND c.email IS NOT NULL AND c.expires_at > statement_timestamp();
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.resolve_invitation_target(text, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.resolve_invitation_target(text, text)
  TO research_tracker_app;

-- Keep the tenant lookups as private implementation details of the resolver.
REVOKE ALL ON FUNCTION public.find_project_tenant_for_invitation(uuid),
  public.find_module_tenant_for_invitation(uuid), public.find_task_tenant_for_invitation(uuid),
  public.find_note_tenant_for_invitation(uuid)
  FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;

DROP FUNCTION public.find_project_title_for_invitation(uuid);
DROP FUNCTION public.find_module_title_for_invitation(uuid);
DROP FUNCTION public.find_task_title_for_invitation(uuid);
DROP FUNCTION public.find_note_title_for_invitation(uuid);
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.find_project_titles_for_invitations(target_project_ids uuid[])
RETURNS TABLE(project_id uuid, title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT i.project_id, target.title
  FROM public.project_invitations i
  CROSS JOIN LATERAL public.resolve_invitation_target('project', i.token) target
  WHERE i.project_id = ANY(target_project_ids) AND target.tenant_id IS NOT NULL;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.find_module_titles_for_invitations(target_module_ids uuid[])
RETURNS TABLE(module_id uuid, title text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT i.module_id, target.title
  FROM public.module_invitations i
  CROSS JOIN LATERAL public.resolve_invitation_target('module', i.token) target
  WHERE i.module_id = ANY(target_module_ids) AND target.tenant_id IS NOT NULL;
$$;
