// Generates a private, self-contained HTML report plus CSV extracts. It uses
// the migration/admin database role and is intentionally not exposed by the
// application API or user interface.
//
// Usage (from database/migrations):
//   pnpm analytics:report
//   pnpm analytics:report -- --days 30 --out ./usage-report
//   pnpm analytics:report -- --deidentified
//   pnpm analytics:report -- --aggregate-only --workspace <uuid> --from 2027-01-01 --through 2027-01-31
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

import {
  loadTrialUsage,
  parseUsageReportArgs,
  renderTrialUsage,
} from "./trial-usage.mjs";
import { buildUsageReport, toCsv } from "./usage-report.mjs";

const { Client } = pg;
const now = new Date();
const generatedAt = now.toISOString();
const args = parseUsageReportArgs(process.argv.slice(2), now);
const required = [
  "POSTGRES_MIGRATION_HOST",
  "POSTGRES_MIGRATION_PORT",
  "POSTGRES_MIGRATION_USER",
  "POSTGRES_MIGRATION_PASSWORD",
  "POSTGRES_DB",
];
const missing = required.filter((name) => !process.env[name]);
if (missing.length)
  throw new Error(`Missing required variables: ${missing.join(", ")}`);

const sslMode = process.env.POSTGRES_MIGRATION_SSL_MODE ?? "require";
const ssl =
  sslMode === "disable"
    ? false
    : sslMode === "verify-full"
      ? {
          rejectUnauthorized: true,
          ca: process.env.POSTGRES_MIGRATION_SSL_CA?.replace(/\\n/g, "\n"),
        }
      : { rejectUnauthorized: false };
const client = new Client({
  host: process.env.POSTGRES_MIGRATION_HOST,
  port: Number(process.env.POSTGRES_MIGRATION_PORT),
  user: process.env.POSTGRES_MIGRATION_USER,
  password: process.env.POSTGRES_MIGRATION_PASSWORD,
  database: process.env.POSTGRES_DB,
  ssl,
  connectionTimeoutMillis: 10_000,
  application_name: "flow-in-motion-private-usage-report",
});

await client.connect();
try {
  if (args.aggregateOnly) await exportTrialUsage();
  else await exportDetailedUsage();
} finally {
  await client.end();
}

async function exportTrialUsage() {
  const out = path.resolve(args.out);
  const data = await loadTrialUsage(client, args, generatedAt);
  const files = renderTrialUsage({ args, data, generatedAt });
  await mkdir(out, { recursive: true, mode: 0o700 });
  const entries = await readdir(out, { withFileTypes: true });
  if (
    entries.some(
      (entry) => !entry.isFile() || !Object.hasOwn(files, entry.name),
    )
  ) {
    throw new Error(
      "Choose a dedicated output directory for the aggregate trial report",
    );
  }
  await Promise.all(
    Object.entries(files).map(([name, contents]) =>
      writeFile(path.join(out, name), contents, { mode: 0o600 }),
    ),
  );
  console.log(`Private trial summary and CSVs written to ${out}`);
}

async function exportDetailedUsage() {
  const sinceSql = `timezone('Australia/Sydney', now())::date - ($1::int - 1)`;
  const [
    totalsResult,
    activityResult,
    pagesResult,
    snapshotsResult,
    unattributedResult,
  ] = await Promise.all([
    client.query(`
      SELECT
        count(DISTINCT membership.user_id)::int AS registered_users,
        count(DISTINCT event.user_id)::int AS ever_active_users,
        timezone('Australia/Sydney', now())::date::text AS current_day
      FROM tenant_memberships membership
      INNER JOIN users app_user ON app_user.id = membership.user_id
      LEFT JOIN analytics_events event ON event.user_id = membership.user_id
        AND event.tenant_id = membership.tenant_id
      WHERE membership.status = 'active'
        AND membership.joined_at IS NOT NULL
        AND app_user.external_auth_id IS NOT NULL
    `),
    client.query(
      `
      SELECT
        event.tenant_id, event.user_id, tenant.name AS tenant_name,
        app_user.display_name, app_user.full_name, app_user.email,
        timezone('Australia/Sydney', event.created_at)::date::text AS activity_date,
        count(DISTINCT event.session_id)::int AS sessions,
        count(*) FILTER (WHERE event.name = 'page_view')::int AS page_views
      FROM analytics_events event
      INNER JOIN users app_user ON app_user.id = event.user_id
      INNER JOIN tenants tenant ON tenant.id = event.tenant_id
      WHERE event.created_at >= ((${sinceSql})::timestamp AT TIME ZONE 'Australia/Sydney')
      GROUP BY event.tenant_id, event.user_id, tenant.name, app_user.display_name,
        app_user.full_name, app_user.email, activity_date
      ORDER BY activity_date DESC, tenant.name, app_user.display_name, app_user.email
    `,
      [args.days],
    ),
    client.query(
      `
      SELECT
        event.tenant_id, event.user_id, tenant.name AS tenant_name,
        app_user.display_name, app_user.full_name, app_user.email,
        timezone('Australia/Sydney', event.created_at)::date::text AS activity_date,
        coalesce(event.page_key, 'legacy_unclassified') AS page_key,
        event.feature_key,
        count(*)::int AS visits
      FROM analytics_events event
      INNER JOIN users app_user ON app_user.id = event.user_id
      INNER JOIN tenants tenant ON tenant.id = event.tenant_id
      WHERE event.name = 'page_view'
        AND event.created_at >= ((${sinceSql})::timestamp AT TIME ZONE 'Australia/Sydney')
      GROUP BY event.tenant_id, event.user_id, tenant.name, app_user.display_name,
        app_user.full_name, app_user.email, activity_date, event.page_key, event.feature_key
      ORDER BY activity_date DESC, visits DESC
    `,
      [args.days],
    ),
    client.query(
      `
      SELECT snapshot.*, tenant.name AS tenant_name, app_user.display_name,
        app_user.full_name, app_user.email,
        snapshot.snapshot_date::text AS snapshot_date
      FROM usage_daily_snapshots snapshot
      INNER JOIN users app_user ON app_user.id = snapshot.user_id
      INNER JOIN tenants tenant ON tenant.id = snapshot.tenant_id
      WHERE snapshot.snapshot_date >= (${sinceSql})::date
      ORDER BY snapshot.snapshot_date DESC, tenant.name, app_user.display_name, app_user.email
    `,
      [args.days],
    ),
    client.query(`
      SELECT tenant_id, count(*)::int AS paper_count
      FROM modules
      WHERE created_by IS NULL AND archived_at IS NULL
      GROUP BY tenant_id
    `),
  ]);

  const report = buildUsageReport({
    generatedAt: new Date().toISOString(),
    days: args.days,
    totals: totalsResult.rows[0],
    dailyActivity: activityResult.rows,
    pageVisits: pagesResult.rows,
    snapshots: snapshotsResult.rows,
    unattributedPapers: unattributedResult.rows,
    deidentified: args.deidentified,
  });
  const out = path.resolve(args.out);
  await mkdir(out, { recursive: true });
  await Promise.all([
    writeFile(path.join(out, "report.html"), report.html),
    writeFile(
      path.join(out, "daily-users.csv"),
      toCsv(report.dailyRows, [
        { key: "date", label: "Date" },
        { key: "workspace", label: "Workspace" },
        { key: "participant", label: "User" },
        { key: "sessions", label: "Uses (sessions)" },
        { key: "pageViews", label: "Page visits" },
        { key: "projects", label: "Projects" },
        { key: "papers", label: "Papers" },
        { key: "tasks", label: "Tasks" },
        { key: "notes", label: "Notes" },
      ]),
    ),
    writeFile(
      path.join(out, "daily-pages.csv"),
      toCsv(report.pageRows, [
        { key: "date", label: "Date" },
        { key: "workspace", label: "Workspace" },
        { key: "participant", label: "User" },
        { key: "page", label: "Page" },
        { key: "visits", label: "Visits" },
      ]),
    ),
    writeFile(
      path.join(out, "daily-inventory.csv"),
      toCsv(report.snapshotRows, [
        { key: "date", label: "Date" },
        { key: "workspace", label: "Workspace" },
        { key: "participant", label: "User" },
        { key: "projects", label: "Projects" },
        { key: "papers", label: "Papers" },
        { key: "tasks", label: "Tasks" },
        { key: "notes", label: "Notes" },
      ]),
    ),
    writeFile(
      path.join(out, "platform-pages.csv"),
      toCsv(report.platformPageRows, [
        { key: "page", label: "Page" },
        { key: "visits", label: "Visits" },
      ]),
    ),
  ]);
  console.log(`Private usage report written to ${out}`);
  console.log(
    "Open report.html in a browser; CSV files are included for further analysis.",
  );
}
