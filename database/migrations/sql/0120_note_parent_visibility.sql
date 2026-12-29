-- An explicit note share does not grant parent access. Check archival
-- without revealing parent details or allowing arbitrary note lookups.
CREATE FUNCTION public.note_parents_active(target_note_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.notes t
    WHERE t.id = target_note_id
      AND (
        t.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR public.is_note_member(t.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
      )
      AND public.find_note_tenant_for_invitation(t.id) IS NOT NULL
  );
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.note_parents_active(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.note_parents_active(uuid)
  TO research_tracker_app;
