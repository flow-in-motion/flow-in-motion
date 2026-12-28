-- Snapshot rows are private. Runtime only calls the dedicated capture functions.
REVOKE ALL ON TABLE public.usage_daily_snapshots, public.usage_weekly_snapshots
  FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;
--> statement-breakpoint

-- Funding links are created and removed. The pin is the only editable link field.
REVOKE UPDATE ON TABLE public.funding_notes, public.funding_tasks FROM research_tracker_app;
GRANT UPDATE (pinned) ON TABLE public.funding_notes TO research_tracker_app;
