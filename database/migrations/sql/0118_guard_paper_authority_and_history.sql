-- Account deletion cascades through papers and submissions. Their history
-- triggers fire at the end of that statement and would reference the account
-- or workspace that was just removed. Skip only those events. Events without
-- an actor keep their existing behaviour.
CREATE FUNCTION internal.skip_orphaned_change_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.tenants t WHERE t.id = NEW.tenant_id)
    OR (NEW.changed_by IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = NEW.changed_by)) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.skip_orphaned_change_event()
  FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;
CREATE TRIGGER skip_orphaned_change_event BEFORE INSERT ON public.research_change_events
  FOR EACH ROW EXECUTE FUNCTION internal.skip_orphaned_change_event();
--> statement-breakpoint

-- Owning the parent project grants paper management. Without this guard an
-- ordinary paper collaborator could move a shared paper into a project of
-- their own, or claim its creator field, and take over the roster.
-- Collaborators can still make a paper independent, which grants them nothing.
CREATE FUNCTION internal.guard_paper_authority()
RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user <> 'research_tracker_app' THEN RETURN NEW; END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
    RAISE EXCEPTION 'Paper creator and workspace cannot be reassigned' USING ERRCODE = '42501';
  END IF;
  IF NEW.project_id IS NOT NULL AND NEW.project_id IS DISTINCT FROM OLD.project_id
    AND NOT public.check_module_manage_access(OLD.tenant_id, OLD.id,
      NULLIF(current_setting('app.current_user_id', true), '')::uuid) THEN
    RAISE EXCEPTION 'Only a paper manager can move this paper' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.guard_paper_authority()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.guard_paper_authority() TO research_tracker_app;
CREATE TRIGGER guard_paper_authority BEFORE UPDATE OF tenant_id, created_by, project_id ON public.modules
  FOR EACH ROW EXECUTE FUNCTION internal.guard_paper_authority();
--> statement-breakpoint

-- Global reference values are visible to everyone through one policy that also
-- covered DELETE. The application only removes a workspace's own stages.
CREATE POLICY enum_delete_scoped ON public."enum" AS RESTRICTIVE
  FOR DELETE TO research_tracker_app
  USING (tenant_id IS NOT NULL OR project_id IS NOT NULL OR module_id IS NOT NULL);
