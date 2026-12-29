-- A task is hidden while its project or paper is archived. The API answered
-- that by reading the parent, so an invitee holding one task inside a project
-- that is closed to them was told the task did not exist. Answer only whether
-- the parents are active, and only for a task the caller created or belongs to.
CREATE FUNCTION public.task_parents_active(target_task_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.tasks t
    WHERE t.id = target_task_id
      AND (
        t.created_by = NULLIF(current_setting('app.current_user_id', true), '')::uuid
        OR public.is_task_member(t.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)
      )
      AND public.find_task_tenant_for_invitation(t.id) IS NOT NULL
  );
$$;
--> statement-breakpoint

REVOKE ALL ON FUNCTION public.task_parents_active(uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.task_parents_active(uuid)
  TO research_tracker_app;
