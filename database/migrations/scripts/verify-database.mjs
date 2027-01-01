import pg from "pg";
import { connectionOptions, migrationRole, platformRoles, runtimeRole } from "./database-connection.mjs";
import { readAppliedMigrations, readMigrationHistory } from "./migration-history.mjs";

// The migration role owns application objects. Keep the contract independent of
// the live catalog so missing tables and unintended blanket grants are detected.
const fullDml = [
  "analytics_events", "calendar_events", "conference_modules", "conference_projects",
  "conferences", "enum", "feedback", "funding_modules", "funding_projects", "fundings",
  "module_collaborators", "module_invitations", "module_submissions", "modules",
  "note_invitations", "note_members", "notes", "project_collaborators", "project_invitations",
  "projects", "task_invitations", "task_members", "tasks", "tenant_memberships", "tenant_sequences",
  "tenants", "user_preferences", "user_workspace_preferences", "users", "workspace_contexts",
];
const privateTables = ["usage_daily_snapshots", "usage_weekly_snapshots"];
const linkTables = [
  "funding_tasks", "hdr_papers", "hdr_projects", "professional_record_papers", "professional_record_projects",
];
const entryFields = ["content", "updated_at"];
const timerFields = ["duration_seconds", "ended_at", "note", "running_since", "started_at", "updated_at"];
const updateColumns = {
  academic_review_notes: entryFields,
  academic_reviews: [
    "abstract", "completed_at", "country", "degree_type", "due_on", "fee", "journal_name",
    "journal_ranking", "manuscript_reference", "manuscript_title", "requested_on", "school",
    "status", "student_name", "student_number", "supervisor_name_1", "supervisor_name_2",
    "thesis_title", "university_name", "updated_at",
  ],
  due_reminder_states: ["dismissed_at", "seen_stage", "updated_at"],
  funding_notes: ["pinned"],
  hdr_discussion_notes: entryFields,
  invitations: ["email", "expires_at", "role", "status", "token", "updated_at"],
  hdr_people: [
    "category", "conferences", "email", "name", "research_topic", "start_date",
    "student_classification", "submission_due_date", "supervision_type", "type", "updated_at",
  ],
  note_entries: entryFields,
  professional_records: [
    "amendments", "application_date", "approval_number", "category", "data_sharing_status",
    "documents", "end_date", "expiry_date", "name", "notes", "organisation", "role",
    "start_date", "updated_at",
  ],
  task_description_entries: entryFields,
  task_time_entries: timerFields,
  work_time_entries: timerFields,
};

const grants = new Map([
  ...fullDml.map((name) => [name, ["SELECT", "INSERT", "UPDATE", "DELETE"]]),
  ...privateTables.map((name) => [name, []]),
  ...[...linkTables, ...Object.keys(updateColumns)].map((name) => [name, ["SELECT", "INSERT", "DELETE"]]),
  ["research_change_events", ["SELECT", "INSERT"]],
  ["paper_time_entries", ["SELECT"]],
]);

const expectedFunctions = [
  "can_access_funding", "check_module_access", "check_module_collaborator", "check_module_manage_access",
  "check_project_collaborator", "check_tenant_membership", "cleanup_archived_modules",
  "cleanup_archived_projects", "find_module_invitation_by_token", "find_module_tenant_for_invitation",
  "find_module_titles_for_invitations", "find_note_invitation_by_token",
  "find_note_tenant_for_invitation", "find_project_invitation_by_token",
  "find_project_tenant_for_invitation", "find_project_titles_for_invitations",
  "find_task_invitation_by_token", "find_task_tenant_for_invitation",
  "get_owner_role_id", "is_conference_module_collaborator", "is_conference_project_collaborator",
  "is_module_collaborator", "is_note_member", "is_paper_owner", "is_project_collaborator", "is_task_member", "is_tenant_member",
  "shared_paper_workspaces", "shares_module_with", "shares_note_with", "shares_project_with", "shares_task_with",
  "note_parents_active", "task_parents_active",
  "resolve_invitation_target", "work_time_hdr_target", "work_time_review_target",
].map((name) => "public." + name);
expectedFunctions.push("internal.capture_daily_usage_snapshots", "internal.capture_weekly_usage_snapshots",
  "internal.paper_archive_operation", "internal.can_join_roster", "internal.close_private_invitations",
  "internal.cleanup_deleted_user_invitations", "internal.guard_invitation_accounts",
  "internal.skip_orphaned_change_event");
const historyTriggers = {
  modules: "record_paper_research_changes",
  module_submissions: "record_submission_research_changes",
  tasks: "record_task_research_changes",
  fundings: "record_funding_research_changes",
};
const privateFunctions = new Set([
  "public.find_project_tenant_for_invitation", "public.find_module_tenant_for_invitation",
  "public.find_task_tenant_for_invitation", "public.find_note_tenant_for_invitation",
  "internal.cleanup_deleted_user_invitations", "internal.guard_invitation_accounts",
  "internal.skip_orphaned_change_event",
]);
const securityTriggers = [
  ...["projects", "tasks", "notes"].map((table) => [table, "guard_roster_authority", false]),
  ...["tasks", "notes"].map((table) => [table, "close_private_invitations", true]),
  ...["project_invitations", "module_invitations", "task_invitations", "note_invitations"]
    .map((table) => [table, "guard_invitation_update", false]),
  ...["invitations", "project_invitations", "module_invitations", "task_invitations", "note_invitations"]
    .map((table) => [table, "guard_invitation_accounts", true]),
  ["users", "cleanup_deleted_user_invitations", true],
  ["modules", "guard_paper_authority", false],
  ["research_change_events", "skip_orphaned_change_event", true],
];
const searchPaths = new Map([
  ["public.cleanup_archived_modules", "pg_catalog, public, pg_temp"],
  ["public.cleanup_archived_projects", "pg_catalog, public, pg_temp"],
  ["public.is_conference_module_collaborator", '""'],
  ["public.work_time_hdr_target", "pg_catalog, public"],
  ["public.work_time_review_target", "pg_catalog, public"],
  ["internal.paper_archive_operation", "pg_catalog, pg_temp"],
  ["internal.cleanup_deleted_user_invitations", "pg_catalog, pg_temp"],
  ["internal.guard_invitation_accounts", "pg_catalog, pg_temp"],
  ["internal.skip_orphaned_change_event", "pg_catalog, pg_temp"],
]);
const referenceCounts = {
  importance: 4, module_pipeline_stage: 15, paper_status: 3, project_role: 4,
  project_status: 8, task_status: 4, visibility: 2,
};

const client = new pg.Client(connectionOptions(process.env, "migration"));
const failures = [];

async function verifyRoles() {
  const { rows } = await client.query(`
    SELECT rolname, rolcanlogin, rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls AS elevated
      FROM pg_roles WHERE rolname = ANY($1::text[])
  `, [[migrationRole, runtimeRole, ...platformRoles]]);
  for (const role of [migrationRole, runtimeRole, ...platformRoles]) {
    const state = rows.find((row) => row.rolname === role);
    if (!state) throw new Error("Missing database role: " + role);
    if ([migrationRole, runtimeRole].includes(role) && (!state.rolcanlogin || state.elevated)) {
      failures.push("Unexpected login or elevated role attributes: " + role);
    }
  }
  const { rows: [state] } = await client.query(`
    SELECT current_user AS actor, pg_has_role($1, $2, 'MEMBER') AS inherits_owner,
           has_schema_privilege($1, 'public', 'CREATE') OR has_schema_privilege($1, 'internal', 'CREATE')
             OR has_database_privilege($1, current_database(), 'CREATE') AS can_create,
           has_schema_privilege($1, 'public', 'USAGE') AND has_schema_privilege($1, 'internal', 'USAGE')
             AS can_use
  `, [runtimeRole, migrationRole]);
  if (state.actor !== migrationRole) throw new Error("Verification requires the migration role");
  if (state.inherits_owner || state.can_create || !state.can_use) failures.push("Invalid runtime schema or owner privileges");
}

async function verifyTables() {
  // Resolve privileges by OID, including inherited and per-column grants.
  const { rows } = await client.query(`
    SELECT c.relname AS name, c.relrowsecurity AS rls, c.relowner = current_user::regrole AS owned,
           EXISTS (SELECT FROM pg_policy WHERE polrelid = c.oid) AS policies,
           ARRAY(SELECT privilege FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) privilege
                  WHERE has_table_privilege($1, c.oid, privilege)) AS permissions,
           ARRAY(SELECT attname::text FROM pg_attribute
                  WHERE attrelid = c.oid AND attnum > 0 AND NOT attisdropped
                    AND has_column_privilege($1, c.oid, attnum, 'UPDATE')) AS editable,
           has_any_column_privilege($1, c.oid, 'SELECT') AS can_read,
           has_any_column_privilege($1, c.oid, 'INSERT') AS can_insert,
           ARRAY(SELECT role FROM unnest($2::text[]) role
                  WHERE has_any_column_privilege(role, c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
                     OR has_table_privilege(role, c.oid, 'DELETE, TRUNCATE, TRIGGER')) AS exposed
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
       AND (c.relowner = current_user::regrole OR c.relname = ANY($3::text[]))
  `, [runtimeRole, platformRoles, [...grants.keys()]]);
  for (const [name, expected] of grants) {
    const table = rows.find((row) => row.name === name);
    if (!table) {
      failures.push("Missing table: " + name);
      continue;
    }
    if (!table.owned || !table.rls || table.policies === privateTables.includes(name)) {
      failures.push("Unexpected ownership, RLS or policy state: " + name);
    }
    if (table.permissions.join() !== expected.join() ||
        table.can_read !== expected.includes("SELECT") || table.can_insert !== expected.includes("INSERT")) {
      failures.push("Unexpected runtime grants on " + name + ": " + table.permissions.join(", "));
    }
    if (!expected.includes("UPDATE") && table.editable.sort().join() !== (updateColumns[name] ?? []).join()) {
      failures.push("Unexpected runtime UPDATE columns on " + name + ": " + table.editable.join(", "));
    }
    if (table.exposed.length) failures.push("Data API access on " + name + ": " + table.exposed.join(", "));
  }
  for (const row of rows) {
    if (!grants.has(row.name)) failures.push("Unverified application table: " + row.name);
  }
}

async function verifyFunctions() {
  const { rows } = await client.query(`
    SELECT n.nspname || '.' || p.proname AS name, p.prosecdef, p.proconfig,
           has_function_privilege($1, p.oid, 'EXECUTE') AS runtime_execute,
           EXISTS (SELECT FROM unnest($2::text[]) role
                    WHERE has_function_privilege(role, p.oid, 'EXECUTE')) AS exposed
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'internal') AND p.proowner = current_user::regrole
  `, [runtimeRole, platformRoles]);
  for (const name of expectedFunctions) {
    if (!rows.some((fn) => fn.name === name && fn.prosecdef)) failures.push("Missing SECURITY DEFINER function: " + name);
  }
  for (const fn of rows) {
    const path = searchPaths.get(fn.name) ?? "public, pg_temp";
    if (fn.prosecdef && !fn.proconfig?.includes("search_path=" + path)) failures.push("Unexpected search_path: " + fn.name);
    if (fn.runtime_execute === privateFunctions.has(fn.name) || fn.exposed) failures.push("Unexpected EXECUTE grants: " + fn.name);
  }

  const triggers = await client.query(`
    SELECT c.relname, t.tgname, p.prosecdef
      FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_proc p ON p.oid = t.tgfoid
     WHERE c.relnamespace = 'public'::regnamespace AND p.pronamespace = 'internal'::regnamespace
       AND p.proname = t.tgname AND p.proowner = current_user::regrole
       AND t.tgenabled IN ('O', 'A') AND NOT t.tgisinternal
  `);
  const expectedTriggers = [
    ...Object.entries(historyTriggers).map(([table, name]) => [table, name, false]),
    ...securityTriggers,
  ];
  for (const [table, name, definer] of expectedTriggers) {
    if (!triggers.rows.some((row) => row.relname === table && row.tgname === name && row.prosecdef === definer)) {
      failures.push(`Missing or improperly configured trigger: ${table}.${name}`);
    }
  }
}

async function verifyReferenceData() {
  // Scoped enum rows and participant data are valid on upgrades.
  const { rows } = await client.query(`
    SELECT category, count(*)::integer AS count
      FROM public."enum"
     WHERE tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL
     GROUP BY category
  `);
  if (rows.length !== Object.keys(referenceCounts).length ||
      rows.some(({ category, count }) => referenceCounts[category] !== count)) {
    failures.push("Unexpected global reference categories or row counts");
  }

  if (process.argv.includes("--empty")) {
    for (const table of grants.keys()) {
      const scope = table === "enum" ? "WHERE tenant_id IS NOT NULL OR project_id IS NOT NULL OR module_id IS NOT NULL" : "";
      const result = await client.query(`SELECT 1 FROM public."${table}" ${scope} LIMIT 1`);
      if (result.rowCount) failures.push("Application data present: " + table);
    }
  }
}

try {
  const history = await readMigrationHistory();
  await client.connect();
  await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await verifyRoles();
  const applied = await readAppliedMigrations(client, history);
  if (applied !== history.length) throw new Error(`Only ${applied} of ${history.length} migrations applied`);
  await verifyTables();
  await verifyFunctions();
  await verifyReferenceData();
  if (failures.length) throw new Error("Database verification failed:\n- " + failures.join("\n- "));
  await client.query("ROLLBACK");
  console.log(`Verified ${history.length} migrations, ${grants.size} RLS tables, runtime and Data API privileges, ` +
    `${expectedFunctions.length} SECURITY DEFINER functions, history and security triggers, and global reference counts.`);
} finally {
  await client.end();
}
