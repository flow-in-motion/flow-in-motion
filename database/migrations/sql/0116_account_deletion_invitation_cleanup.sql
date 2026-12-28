-- The shared runtime login may delete only the account in its request context.
-- The existing all-command policy also exposes users for provisioning and rosters.
CREATE POLICY users_deletion_self ON public.users AS RESTRICTIVE
  FOR DELETE TO research_tracker_app
  USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint

-- Senders, recipients and tenant owners can read or remove invitations.
-- Only the tenant owner can issue or edit them.
DROP POLICY invitations_visibility ON public.invitations;
CREATE POLICY invitations_select ON public.invitations
  FOR SELECT TO research_tracker_app
  USING (
    invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u
      WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND lower(u.email) = lower(invitations.email))
    OR EXISTS (SELECT 1 FROM public.tenants t
      WHERE t.id = invitations.tenant_id
        AND t.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  );
CREATE POLICY invitations_delete ON public.invitations
  FOR DELETE TO research_tracker_app
  USING (
    invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    OR EXISTS (SELECT 1 FROM public.users u
      WHERE u.id = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        AND lower(u.email) = lower(invitations.email))
    OR EXISTS (SELECT 1 FROM public.tenants t
      WHERE t.id = invitations.tenant_id
        AND t.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  );
CREATE POLICY invitations_insert ON public.invitations
  FOR INSERT TO research_tracker_app
  WITH CHECK (
    invited_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
    AND EXISTS (SELECT 1 FROM public.tenants t
      WHERE t.id = invitations.tenant_id AND t.owner_user_id = invitations.invited_by)
  );
CREATE POLICY invitations_update ON public.invitations
  FOR UPDATE TO research_tracker_app
  USING (EXISTS (SELECT 1 FROM public.tenants t
    WHERE t.id = invitations.tenant_id
      AND t.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid))
  WITH CHECK (EXISTS (SELECT 1 FROM public.tenants t
    WHERE t.id = invitations.tenant_id
      AND t.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid));
REVOKE UPDATE ON public.invitations FROM research_tracker_app;
GRANT UPDATE (email, role, status, token, expires_at, updated_at)
  ON public.invitations TO research_tracker_app;
--> statement-breakpoint

-- The account row supplies the email. Sender rows are removed by existing
-- foreign key cascades. These deletes share the account deletion transaction.
CREATE FUNCTION internal.cleanup_deleted_user_invitations()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.users u
    WHERE u.id <> OLD.id AND lower(u.email) = lower(OLD.email)
  ) THEN
    RAISE EXCEPTION 'Resolve duplicate case-insensitive account emails before deleting this account'
      USING ERRCODE = '23514';
  END IF;

  DELETE FROM public.invitations WHERE lower(email) = lower(OLD.email);
  DELETE FROM public.project_invitations WHERE lower(email) = lower(OLD.email);
  DELETE FROM public.module_invitations WHERE lower(email) = lower(OLD.email);
  DELETE FROM public.task_invitations WHERE lower(email) = lower(OLD.email);
  DELETE FROM public.note_invitations WHERE lower(email) = lower(OLD.email);
  RETURN OLD;
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION internal.cleanup_deleted_user_invitations()
  FROM PUBLIC, research_tracker_app, anon, authenticated, service_role;
--> statement-breakpoint

CREATE TRIGGER cleanup_deleted_user_invitations
  BEFORE DELETE ON public.users
  FOR EACH ROW EXECUTE FUNCTION internal.cleanup_deleted_user_invitations();
--> statement-breakpoint

CREATE FUNCTION internal.guard_invitation_accounts()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  accounts uuid[];
  has_pending_account boolean;
  locked_accounts integer;
  previous_sender uuid;
  previous_email text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Revocation and expiry can proceed even if a sender or recipient is pending.
    IF NEW.email IS NOT DISTINCT FROM OLD.email
       AND NEW.invited_by = OLD.invited_by
       AND NEW.status NOT IN ('pending', 'accepted') THEN
      RETURN NEW;
    END IF;
    previous_sender := OLD.invited_by;
    previous_email := lower(OLD.email);
  END IF;

  SELECT array_agg(u.id), bool_or(u.status = 'deletion_pending')
    INTO accounts, has_pending_account
    FROM public.users u
   WHERE u.id IN (NEW.invited_by, previous_sender)
      OR lower(u.email) IN (lower(NEW.email), previous_email);

  IF has_pending_account THEN
    RAISE EXCEPTION 'Invitation account is unavailable' USING ERRCODE = '23514';
  END IF;

  -- An UPDATE already holds its invitation row lock. Avoid waiting on an
  -- account deletion that may need that row in order to finish.
  IF TG_OP = 'UPDATE' THEN
    PERFORM u.id FROM public.users u WHERE u.id = ANY(accounts)
      ORDER BY u.id FOR SHARE NOWAIT;
  END IF;

  -- Lock existing accounts through the invitation write. Recheck eligibility
  -- after waiting for an account status update or an account deletion. A new
  -- invitation to an unregistered email remains possible after deletion.
  PERFORM u.id
    FROM public.users u
   WHERE u.id = ANY(accounts)
     AND u.status <> 'deletion_pending'
     AND (u.id IN (NEW.invited_by, previous_sender)
          OR lower(u.email) IN (lower(NEW.email), previous_email))
   ORDER BY u.id
   FOR SHARE;
  GET DIAGNOSTICS locked_accounts = ROW_COUNT;

  IF locked_accounts <> cardinality(accounts) THEN
    RAISE EXCEPTION 'Invitation account is unavailable' USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION internal.guard_invitation_accounts()
  FROM PUBLIC, research_tracker_app, anon, authenticated, service_role;
--> statement-breakpoint

CREATE TRIGGER guard_invitation_accounts
  BEFORE INSERT OR UPDATE OF email, invited_by, status, token, expires_at ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_accounts();
--> statement-breakpoint

CREATE TRIGGER guard_invitation_accounts
  BEFORE INSERT OR UPDATE OF email, invited_by, status, token, expires_at ON public.project_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_accounts();
--> statement-breakpoint

CREATE TRIGGER guard_invitation_accounts
  BEFORE INSERT OR UPDATE OF email, invited_by, status, token, expires_at ON public.module_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_accounts();
--> statement-breakpoint

CREATE TRIGGER guard_invitation_accounts
  BEFORE INSERT OR UPDATE OF email, invited_by, status, token, expires_at ON public.task_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_accounts();
--> statement-breakpoint

CREATE TRIGGER guard_invitation_accounts
  BEFORE INSERT OR UPDATE OF email, invited_by, status, token, expires_at ON public.note_invitations
  FOR EACH ROW EXECUTE FUNCTION internal.guard_invitation_accounts();
