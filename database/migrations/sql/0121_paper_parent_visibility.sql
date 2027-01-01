-- Check a paper's parent without exposing an otherwise private project.
CREATE FUNCTION public.paper_parent_active(target_paper_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.modules m
    WHERE m.id = target_paper_id
      AND public.check_module_access(
        m.tenant_id, m.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid
      )
      AND (m.project_id IS NULL OR EXISTS (
        SELECT 1 FROM public.projects p
        WHERE p.id = m.project_id AND p.tenant_id = m.tenant_id
          AND p.archived_at IS NULL
      ))
  );
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.paper_parent_active(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.paper_parent_active(uuid)
  TO research_tracker_app;
