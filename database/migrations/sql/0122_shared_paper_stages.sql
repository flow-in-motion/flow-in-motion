-- Reordering or hiding paper stages has failed with "infinite recursion detected
-- in policy" since 0076: writing a stage checked module_collaborators, whose
-- policy reads "enum" again. Ask the same question through a function instead.
CREATE FUNCTION public.is_paper_owner(check_module_id uuid, check_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.module_collaborators mc
    WHERE mc.module_id = check_module_id
      AND mc.user_id = check_user_id
      AND mc.role_id = public.get_owner_role_id()
  );
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.is_paper_owner(uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_paper_owner(uuid, uuid)
  TO research_tracker_app;
--> statement-breakpoint

ALTER POLICY enum_visibility ON public."enum"
  WITH CHECK (
    (tenant_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.tenant_memberships
      WHERE tenant_memberships.tenant_id = "enum".tenant_id
        AND tenant_memberships.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND tenant_memberships.status = 'active'
    ))
    OR (project_id IS NOT NULL AND EXISTS (
      SELECT 1 FROM public.projects
      WHERE projects.id = "enum".project_id
        AND projects.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    ))
    OR (module_id IS NOT NULL AND public.is_paper_owner(
      module_id, NULLIF(current_setting('app.current_user_id', true), '')::uuid
    ))
  );
--> statement-breakpoint

-- A workspace that reorders or hides paper stages gets its own stage rows. Let
-- people added to one of its papers read those rows, so the paper shows its real
-- stage and progress. SELECT only: enum_visibility also covers DELETE, so
-- widening it would let them remove the owner's stages.
CREATE FUNCTION public.shared_paper_workspaces()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT DISTINCT mc.tenant_id
  FROM public.module_collaborators mc
  WHERE mc.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.shared_paper_workspaces()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.shared_paper_workspaces()
  TO research_tracker_app;
--> statement-breakpoint

CREATE POLICY enum_shared_paper_stages ON public."enum"
  FOR SELECT
  USING (
    category = 'module_pipeline_stage'
    AND tenant_id IS NOT NULL
    AND tenant_id IN (SELECT public.shared_paper_workspaces())
  );
