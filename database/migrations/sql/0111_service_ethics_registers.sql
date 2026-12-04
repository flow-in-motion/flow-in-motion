CREATE TABLE "professional_record_papers" (
	"record_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"paper_id" uuid NOT NULL,
	CONSTRAINT "professional_record_papers_record_id_paper_id_pk" PRIMARY KEY("record_id","paper_id")
);
--> statement-breakpoint
CREATE TABLE "professional_record_projects" (
	"record_id" uuid NOT NULL,
	"tenant_id" uuid NOT NULL,
	"project_id" uuid NOT NULL,
	CONSTRAINT "professional_record_projects_record_id_project_id_pk" PRIMARY KEY("record_id","project_id")
);
--> statement-breakpoint
CREATE TABLE "professional_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"category" text,
	"organisation" text,
	"role" text,
	"start_date" date,
	"end_date" date,
	"notes" text,
	"approval_number" text,
	"expiry_date" date,
	"documents" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"amendments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "professional_records_id_tenant_key" UNIQUE("id","tenant_id"),
	CONSTRAINT "professional_records_kind_check" CHECK ("professional_records"."kind" IN ('service', 'ethics')),
	CONSTRAINT "professional_records_name_check" CHECK (length(trim("professional_records"."name")) BETWEEN 1 AND 300),
	CONSTRAINT "professional_records_dates_check" CHECK ("professional_records"."start_date" IS NULL OR "professional_records"."end_date" IS NULL OR "professional_records"."end_date" >= "professional_records"."start_date"),
	CONSTRAINT "professional_records_category_check" CHECK ("professional_records"."category" IS NULL OR "professional_records"."category" IN ('University committee', 'Panel', 'Research centre directorship', 'Citizenship role', 'Journal editorial board', 'Other')),
	CONSTRAINT "professional_records_json_check" CHECK (jsonb_typeof("professional_records"."documents") = 'array' AND jsonb_typeof("professional_records"."amendments") = 'array'),
	CONSTRAINT "professional_records_fields_check" CHECK (("professional_records"."kind" = 'service' AND "professional_records"."approval_number" IS NULL AND "professional_records"."expiry_date" IS NULL AND "professional_records"."documents" = '[]'::jsonb AND "professional_records"."amendments" = '[]'::jsonb) OR ("professional_records"."kind" = 'ethics' AND "professional_records"."category" IS NULL AND "professional_records"."organisation" IS NULL AND "professional_records"."role" IS NULL AND "professional_records"."start_date" IS NULL AND "professional_records"."end_date" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "professional_record_papers" ADD CONSTRAINT "professional_record_papers_paper_id_modules_id_fk" FOREIGN KEY ("paper_id") REFERENCES "public"."modules"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_record_papers" ADD CONSTRAINT "professional_record_papers_record_id_tenant_id_professional_records_id_tenant_id_fk" FOREIGN KEY ("record_id","tenant_id") REFERENCES "public"."professional_records"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_record_projects" ADD CONSTRAINT "professional_record_projects_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_record_projects" ADD CONSTRAINT "professional_record_projects_record_id_tenant_id_professional_records_id_tenant_id_fk" FOREIGN KEY ("record_id","tenant_id") REFERENCES "public"."professional_records"("id","tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_records" ADD CONSTRAINT "professional_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "professional_records" ADD CONSTRAINT "professional_records_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "professional_record_papers_paper_idx" ON "professional_record_papers" USING btree ("paper_id");--> statement-breakpoint
CREATE INDEX "professional_record_projects_project_idx" ON "professional_record_projects" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "professional_records_owner_tenant_kind_name_idx" ON "professional_records" USING btree ("owner_user_id","tenant_id","kind","name","id");
--> statement-breakpoint
ALTER TABLE public.professional_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY professional_records_select ON public.professional_records FOR SELECT TO research_tracker_app USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY professional_records_insert ON public.professional_records FOR INSERT TO research_tracker_app WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY professional_records_update ON public.professional_records FOR UPDATE TO research_tracker_app USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) WITH CHECK (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
CREATE POLICY professional_records_delete ON public.professional_records FOR DELETE TO research_tracker_app USING (owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);
--> statement-breakpoint
REVOKE ALL ON public.professional_records FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.professional_records TO research_tracker_app;
--> statement-breakpoint
GRANT UPDATE (name, category, organisation, role, start_date, end_date, notes, approval_number, expiry_date, documents, amendments, updated_at) ON public.professional_records TO research_tracker_app;
--> statement-breakpoint
ALTER TABLE public.professional_record_projects ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY professional_record_projects_select ON public.professional_record_projects FOR SELECT TO research_tracker_app USING (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_projects.record_id AND r.tenant_id = professional_record_projects.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = professional_record_projects.project_id AND p.tenant_id = professional_record_projects.tenant_id AND p.archived_at IS NULL AND (p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid OR public.is_project_collaborator(p.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))));
--> statement-breakpoint
CREATE POLICY professional_record_projects_insert ON public.professional_record_projects FOR INSERT TO research_tracker_app WITH CHECK (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_projects.record_id AND r.tenant_id = professional_record_projects.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = professional_record_projects.project_id AND p.tenant_id = professional_record_projects.tenant_id AND p.archived_at IS NULL AND (p.user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid OR public.is_project_collaborator(p.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid))));
--> statement-breakpoint
CREATE POLICY professional_record_projects_delete ON public.professional_record_projects FOR DELETE TO research_tracker_app USING (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_projects.record_id AND r.tenant_id = professional_record_projects.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
--> statement-breakpoint
REVOKE ALL ON public.professional_record_projects FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.professional_record_projects TO research_tracker_app;
--> statement-breakpoint
ALTER TABLE public.professional_record_papers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY professional_record_papers_select ON public.professional_record_papers FOR SELECT TO research_tracker_app USING (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_papers.record_id AND r.tenant_id = professional_record_papers.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM public.modules p WHERE p.id = professional_record_papers.paper_id AND p.tenant_id = professional_record_papers.tenant_id AND p.archived_at IS NULL AND (p.project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects parent WHERE parent.id = p.project_id AND parent.tenant_id = p.tenant_id AND parent.archived_at IS NULL)) AND public.check_module_access(p.tenant_id, p.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)));
--> statement-breakpoint
CREATE POLICY professional_record_papers_insert ON public.professional_record_papers FOR INSERT TO research_tracker_app WITH CHECK (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_papers.record_id AND r.tenant_id = professional_record_papers.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM public.modules p WHERE p.id = professional_record_papers.paper_id AND p.tenant_id = professional_record_papers.tenant_id AND p.archived_at IS NULL AND (p.project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects parent WHERE parent.id = p.project_id AND parent.tenant_id = p.tenant_id AND parent.archived_at IS NULL)) AND public.check_module_access(p.tenant_id, p.id, NULLIF(current_setting('app.current_user_id', true), '')::uuid)));
--> statement-breakpoint
CREATE POLICY professional_record_papers_delete ON public.professional_record_papers FOR DELETE TO research_tracker_app USING (EXISTS (SELECT 1 FROM public.professional_records r WHERE r.id = professional_record_papers.record_id AND r.tenant_id = professional_record_papers.tenant_id AND r.kind = 'ethics' AND r.owner_user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid AND r.tenant_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid));
--> statement-breakpoint
REVOKE ALL ON public.professional_record_papers FROM PUBLIC, anon, authenticated, service_role, research_tracker_app;
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.professional_record_papers TO research_tracker_app;
