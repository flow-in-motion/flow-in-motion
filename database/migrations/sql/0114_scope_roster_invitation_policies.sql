-- Membership INSERT happens before the API marks the invitation accepted. The
-- request transaction supplies the same token hash used for the initial lookup.
-- Lock the target first, then recheck the exact invitation under lock. Keep
-- creator management independent of the invitee's active workspace.
CREATE FUNCTION internal.can_join_roster(
  kind text, target uuid, workspace uuid, member_id uuid, assigned_role uuid
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor uuid := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
  acceptance text := NULLIF(current_setting('app.accepting_invitation_token', true), '');
  manager uuid;
  direct_project uuid;
  paper uuid;
  paper_project uuid;
  visibility uuid;
  recipient text;
  role_name text;
  expiry timestamptz;
BEGIN
  IF actor IS NULL THEN RETURN false; END IF;
  CASE kind
    WHEN 'project' THEN
      SELECT user_id INTO manager FROM public.projects
      WHERE id = target AND tenant_id = workspace AND archived_at IS NULL FOR SHARE;
      IF NOT FOUND THEN RETURN false; END IF;
    WHEN 'module' THEN
      paper := target;
    WHEN 'task' THEN
      SELECT created_by, visibility_id, project_id, module_id INTO manager, visibility, direct_project, paper FROM public.tasks
      WHERE id = target AND tenant_id = workspace FOR SHARE;
    WHEN 'note' THEN
      SELECT created_by, visibility_id, project_id, module_id INTO manager, visibility, direct_project, paper FROM public.notes
      WHERE id = target AND tenant_id = workspace FOR SHARE;
    ELSE RETURN false;
  END CASE;

  IF kind IN ('task', 'note') AND NOT EXISTS (
    SELECT 1 FROM public."enum" WHERE id = visibility AND category = 'visibility'
      AND value = 'Shared' AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL
  ) THEN RETURN false; END IF;
  IF paper IS NOT NULL THEN
    SELECT project_id INTO paper_project FROM public.modules
    WHERE id = paper AND tenant_id = workspace AND archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  IF direct_project IS NOT NULL THEN
    PERFORM 1 FROM public.projects WHERE id = direct_project
      AND tenant_id = workspace AND archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  IF paper_project IS NOT NULL AND paper_project IS DISTINCT FROM direct_project THEN
    PERFORM 1 FROM public.projects WHERE id = paper_project
      AND tenant_id = workspace AND archived_at IS NULL FOR SHARE;
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  IF kind = 'module' AND public.check_module_manage_access(workspace, target, actor) THEN
    RETURN true;
  END IF;
  IF manager = actor THEN RETURN true; END IF;
  IF member_id IS DISTINCT FROM actor OR acceptance IS NULL THEN RETURN false; END IF;

  -- Account deletion takes an exclusive lock on this user. An acceptance
  -- already in progress holds a share lock until its transaction completes.
  SELECT lower(email) INTO recipient FROM public.users
  WHERE id = actor AND status = 'active' FOR SHARE NOWAIT;
  IF NOT FOUND THEN RETURN false; END IF;
  IF kind IN ('project', 'module') THEN
    SELECT value INTO role_name FROM public."enum"
    WHERE id = assigned_role AND category = 'project_role'
      AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL;
  END IF;
  CASE kind
    WHEN 'project' THEN
      SELECT expires_at INTO expiry FROM public.project_invitations
      WHERE project_id = target AND invited_by = manager AND role = role_name
        AND lower(email) = recipient AND token = acceptance AND status = 'pending' FOR UPDATE;
    WHEN 'module' THEN
      SELECT expires_at INTO expiry FROM public.module_invitations
      WHERE module_id = target AND role = role_name
        AND public.check_module_manage_access(workspace, target, invited_by)
        AND lower(email) = recipient AND token = acceptance AND status = 'pending' FOR UPDATE;
    WHEN 'task' THEN
      SELECT expires_at INTO expiry FROM public.task_invitations
      WHERE task_id = target AND invited_by = manager
        AND lower(email) = recipient AND token = acceptance AND status = 'pending' FOR UPDATE;
    WHEN 'note' THEN
      SELECT expires_at INTO expiry FROM public.note_invitations
      WHERE note_id = target AND invited_by = manager
        AND lower(email) = recipient AND token = acceptance AND status = 'pending' FOR UPDATE;
  END CASE;
  RETURN expiry IS NOT NULL AND expiry > clock_timestamp();
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.can_join_roster(text, uuid, uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.can_join_roster(text, uuid, uuid, uuid, uuid) TO research_tracker_app;
--> statement-breakpoint

-- A user's own row must be selectable for INSERT ... RETURNING before the
-- membership helpers see it. All other rows require access to the parent.
-- Existing private records can have historical membership rows. Keep those
-- rows inert for the parent, dependent entries, roster and shared profiles.
CREATE OR REPLACE FUNCTION public.is_task_member(check_task_id uuid, check_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT FROM public.task_members m
    JOIN public.tasks t ON t.id = m.task_id AND t.tenant_id = m.tenant_id
    JOIN public."enum" e ON e.id = t.visibility_id
    WHERE m.task_id = check_task_id AND m.user_id = check_user_id
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.shares_task_with(check_user_id uuid, target_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT FROM public.task_members m
    JOIN public.task_members other ON other.task_id = m.task_id AND other.tenant_id = m.tenant_id
    WHERE m.user_id = check_user_id AND other.user_id = target_user_id
      AND public.is_task_member(m.task_id, check_user_id)
  );
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.is_note_member(check_note_id uuid, check_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT FROM public.note_members m
    JOIN public.notes t ON t.id = m.note_id AND t.tenant_id = m.tenant_id
    JOIN public."enum" e ON e.id = t.visibility_id
    WHERE m.note_id = check_note_id AND m.user_id = check_user_id
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
  );
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.shares_note_with(check_user_id uuid, target_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT FROM public.note_members m
    JOIN public.note_members other ON other.note_id = m.note_id AND other.tenant_id = m.tenant_id
    WHERE m.user_id = check_user_id AND other.user_id = target_user_id
      AND public.is_note_member(m.note_id, check_user_id)
  );
$$;
--> statement-breakpoint

DROP POLICY project_collaborators_visibility ON public.project_collaborators;
CREATE POLICY project_collaborators_select ON public.project_collaborators FOR SELECT TO research_tracker_app
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_collaborators.project_id
    AND p.tenant_id = project_collaborators.tenant_id));
CREATE POLICY project_collaborators_insert ON public.project_collaborators FOR INSERT TO research_tracker_app
  WITH CHECK (internal.can_join_roster('project', project_id, tenant_id, user_id, role_id));
CREATE POLICY project_collaborators_delete ON public.project_collaborators FOR DELETE TO research_tracker_app
  USING (user_id <> NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_collaborators.project_id AND p.tenant_id = project_collaborators.tenant_id
      AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY project_collaborators_update ON public.project_collaborators FOR UPDATE TO research_tracker_app
  USING (user_id <> NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_collaborators.project_id AND p.tenant_id = project_collaborators.tenant_id
      AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid))
  WITH CHECK (user_id <> NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_collaborators.project_id AND p.tenant_id = project_collaborators.tenant_id
      AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint

DROP POLICY task_members_visibility ON public.task_members;
CREATE POLICY task_members_select ON public.task_members FOR SELECT TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.tasks p WHERE p.id = task_members.task_id
    AND p.tenant_id = task_members.tenant_id)
    OR CASE WHEN user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
         AND NULLIF(current_setting('app.accepting_invitation_token', true), '') IS NOT NULL
       THEN internal.can_join_roster('task', task_id, tenant_id, user_id, NULL)
       ELSE false END);
CREATE POLICY task_members_insert ON public.task_members FOR INSERT TO research_tracker_app
  WITH CHECK (internal.can_join_roster('task', task_id, tenant_id, user_id, NULL));
CREATE POLICY task_members_delete ON public.task_members FOR DELETE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.tasks p
    WHERE p.id = task_members.task_id AND p.tenant_id = task_members.tenant_id
      AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint

DROP POLICY note_members_visibility ON public.note_members;
CREATE POLICY note_members_select ON public.note_members FOR SELECT TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.notes p WHERE p.id = note_members.note_id
    AND p.tenant_id = note_members.tenant_id)
    OR CASE WHEN user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
         AND NULLIF(current_setting('app.accepting_invitation_token', true), '') IS NOT NULL
       THEN internal.can_join_roster('note', note_id, tenant_id, user_id, NULL)
       ELSE false END);
CREATE POLICY note_members_insert ON public.note_members FOR INSERT TO research_tracker_app
  WITH CHECK (internal.can_join_roster('note', note_id, tenant_id, user_id, NULL));
CREATE POLICY note_members_delete ON public.note_members FOR DELETE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.notes p
    WHERE p.id = note_members.note_id AND p.tenant_id = note_members.tenant_id
      AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
--> statement-breakpoint

-- Paper management and invitation deletion remain governed by 0076/0090.
ALTER POLICY module_collaborators_insert ON public.module_collaborators
  WITH CHECK (internal.can_join_roster('module', module_id, tenant_id, user_id, role_id));
--> statement-breakpoint

-- Recipients may see their invitations and accept them, but only the resource
-- manager can issue invitations. Preserve recipient DELETE for account cleanup.
DROP POLICY project_invitations_visibility ON public.project_invitations;
CREATE POLICY project_invitations_select ON public.project_invitations FOR SELECT TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(project_invitations.email)));
CREATE POLICY project_invitations_insert ON public.project_invitations FOR INSERT TO research_tracker_app
  WITH CHECK (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_invitations.project_id AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY project_invitations_update ON public.project_invitations FOR UPDATE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_invitations.project_id AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(project_invitations.email)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.projects p
    WHERE p.id = project_invitations.project_id AND p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR (status = 'accepted' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(project_invitations.email))));
CREATE POLICY project_invitations_delete ON public.project_invitations FOR DELETE TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(project_invitations.email)));
--> statement-breakpoint

DROP POLICY task_invitations_visibility ON public.task_invitations;
CREATE POLICY task_invitations_select ON public.task_invitations FOR SELECT TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(task_invitations.email)));
CREATE POLICY task_invitations_insert ON public.task_invitations FOR INSERT TO research_tracker_app
  WITH CHECK (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.tasks p
    WHERE p.id = task_invitations.task_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY task_invitations_update ON public.task_invitations FOR UPDATE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.tasks p
    WHERE p.id = task_invitations.task_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(task_invitations.email)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.tasks p
    WHERE p.id = task_invitations.task_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR (status = 'accepted' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(task_invitations.email))));
CREATE POLICY task_invitations_delete ON public.task_invitations FOR DELETE TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(task_invitations.email)));
--> statement-breakpoint

DROP POLICY note_invitations_visibility ON public.note_invitations;
CREATE POLICY note_invitations_select ON public.note_invitations FOR SELECT TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(note_invitations.email)));
CREATE POLICY note_invitations_insert ON public.note_invitations FOR INSERT TO research_tracker_app
  WITH CHECK (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.notes p
    WHERE p.id = note_invitations.note_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
CREATE POLICY note_invitations_update ON public.note_invitations FOR UPDATE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.notes p
    WHERE p.id = note_invitations.note_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(note_invitations.email)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.notes p
    WHERE p.id = note_invitations.note_id AND p.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
    OR (status = 'accepted' AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(note_invitations.email))));
CREATE POLICY note_invitations_delete ON public.note_invitations FOR DELETE TO research_tracker_app
  USING (invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
      AND lower(u.email) = lower(note_invitations.email)));
--> statement-breakpoint

-- RLS cannot compare OLD to NEW. An invitee can only acknowledge the token
-- checked by the service, after joining with the invited role. Manager updates
-- remain subject to the table's separate management policies.
CREATE FUNCTION internal.guard_invitation_update() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
DECLARE
  actor uuid := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
  acceptance text := NULLIF(current_setting('app.accepting_invitation_token', true), '');
  manages boolean;
  joined boolean;
BEGIN
  IF current_user <> 'research_tracker_app' THEN RETURN NEW; END IF;
  -- Serialize sending a pending task/note invitation with visibility changes.
  -- Draft placeholders may have no recipient and need not be shareable yet.
  IF NEW.status = 'pending' AND TG_TABLE_NAME IN ('task_invitations', 'note_invitations') THEN
    IF TG_TABLE_NAME = 'task_invitations' THEN
      PERFORM 1 FROM public.tasks t JOIN public."enum" e ON e.id = t.visibility_id
      WHERE t.id = NEW.task_id AND t.created_by = actor
        AND e.category = 'visibility' AND e.value = 'Shared'
        AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL FOR SHARE OF t NOWAIT;
    ELSE
      PERFORM 1 FROM public.notes n JOIN public."enum" e ON e.id = n.visibility_id
      WHERE n.id = NEW.note_id AND n.created_by = actor
        AND e.category = 'visibility' AND e.value = 'Shared'
        AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL FOR SHARE OF n NOWAIT;
    END IF;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'An invitation requires a shared resource' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;
  CASE TG_TABLE_NAME
    WHEN 'project_invitations' THEN
      SELECT EXISTS (SELECT FROM public.projects WHERE id = OLD.project_id AND user_id = actor) INTO manages;
      SELECT EXISTS (
        SELECT FROM public.project_collaborators c JOIN public."enum" e ON e.id = c.role_id
        WHERE c.project_id = OLD.project_id AND c.user_id = actor
          AND e.category = 'project_role' AND e.value = OLD.role
      ) INTO joined;
    WHEN 'module_invitations' THEN
      SELECT EXISTS (SELECT FROM public.modules m WHERE m.id = OLD.module_id
        AND public.check_module_manage_access(m.tenant_id, m.id, actor)) INTO manages;
      SELECT EXISTS (
        SELECT FROM public.module_collaborators c JOIN public."enum" e ON e.id = c.role_id
        WHERE c.module_id = OLD.module_id AND c.user_id = actor
          AND e.category = 'project_role' AND e.value = OLD.role
      ) INTO joined;
    WHEN 'task_invitations' THEN
      SELECT EXISTS (SELECT FROM public.tasks WHERE id = OLD.task_id AND created_by = actor) INTO manages;
      joined := public.is_task_member(OLD.task_id, actor);
    WHEN 'note_invitations' THEN
      SELECT EXISTS (SELECT FROM public.notes WHERE id = OLD.note_id AND created_by = actor) INTO manages;
      joined := public.is_note_member(OLD.note_id, actor);
  END CASE;

  IF manages AND NEW.status <> 'accepted' THEN RETURN NEW; END IF;
  IF OLD.status <> 'pending' OR NEW.status <> 'accepted'
    OR OLD.expires_at IS NULL OR OLD.expires_at <= clock_timestamp()
    OR acceptance IS NULL OR OLD.token IS DISTINCT FROM acceptance
    OR NOT joined OR NOT EXISTS (
      SELECT FROM public.users WHERE id = actor AND status = 'active' AND lower(email) = lower(OLD.email)
    )
    OR (to_jsonb(NEW) - 'status' - 'updated_at') IS DISTINCT FROM
       (to_jsonb(OLD) - 'status' - 'updated_at') THEN
    RAISE EXCEPTION 'Invalid invitation transition' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.guard_invitation_update() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.guard_invitation_update() TO research_tracker_app;
CREATE TRIGGER guard_invitation_update BEFORE UPDATE ON public.project_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_update();
CREATE TRIGGER guard_invitation_update BEFORE UPDATE ON public.module_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_update();
CREATE TRIGGER guard_invitation_update BEFORE INSERT OR UPDATE ON public.task_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_update();
CREATE TRIGGER guard_invitation_update BEFORE INSERT OR UPDATE ON public.note_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_update();
--> statement-breakpoint

-- Roster management follows the original owner. Shared content edits do not
-- authorize reassignment, or switching someone else's resource to Private.
CREATE FUNCTION internal.guard_roster_authority() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_user <> 'research_tracker_app' THEN RETURN NEW; END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'Workspace cannot be reassigned' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'projects' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Project owner cannot be reassigned' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.created_by IS DISTINCT FROM OLD.created_by OR (
    NEW.visibility_id IS DISTINCT FROM OLD.visibility_id AND
    OLD.created_by IS DISTINCT FROM NULLIF(current_setting('app.current_user_id', true), '')::uuid
  ) THEN
    RAISE EXCEPTION 'Invalid creator or visibility change' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.guard_roster_authority() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.guard_roster_authority() TO research_tracker_app;
CREATE TRIGGER guard_roster_authority BEFORE UPDATE OF tenant_id, user_id ON public.projects
  FOR EACH ROW EXECUTE FUNCTION internal.guard_roster_authority();
CREATE TRIGGER guard_roster_authority BEFORE UPDATE OF tenant_id, created_by, visibility_id ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION internal.guard_roster_authority();
CREATE TRIGGER guard_roster_authority BEFORE UPDATE OF tenant_id, created_by, visibility_id ON public.notes
  FOR EACH ROW EXECUTE FUNCTION internal.guard_roster_authority();
--> statement-breakpoint

-- A private interval invalidates outstanding invitations permanently, even if
-- the resource is later shared again. Keep drafts and historical rows intact.
CREATE FUNCTION internal.close_private_invitations() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Also clear stale pre-migration rows on the first transition out of
  -- Private. This needs no rewrite of historical data during the migration.
  IF NOT EXISTS (SELECT FROM public."enum" WHERE id IN (OLD.visibility_id, NEW.visibility_id)
    AND category = 'visibility' AND value = 'Shared' AND tenant_id IS NULL
    AND project_id IS NULL AND module_id IS NULL) THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'tasks' THEN
    UPDATE public.task_invitations SET status = 'revoked', token = NULL, updated_at = now()
      WHERE task_id = NEW.id AND status = 'pending';
    DELETE FROM public.task_members WHERE task_id = NEW.id;
  ELSE
    UPDATE public.note_invitations SET status = 'revoked', token = NULL, updated_at = now()
      WHERE note_id = NEW.id AND status = 'pending';
    DELETE FROM public.note_members WHERE note_id = NEW.id;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION internal.close_private_invitations() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION internal.close_private_invitations() TO research_tracker_app;
CREATE TRIGGER close_private_invitations AFTER UPDATE OF visibility_id ON public.tasks
  FOR EACH ROW WHEN (OLD.visibility_id IS DISTINCT FROM NEW.visibility_id)
  EXECUTE FUNCTION internal.close_private_invitations();
CREATE TRIGGER close_private_invitations AFTER UPDATE OF visibility_id ON public.notes
  FOR EACH ROW WHEN (OLD.visibility_id IS DISTINCT FROM NEW.visibility_id)
  EXECUTE FUNCTION internal.close_private_invitations();
