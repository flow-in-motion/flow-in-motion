import {
  escapeHtml,
  PAGE_LABELS,
  renderUsageReportPage,
  table,
  toCsv,
} from "./usage-report.mjs";

const TIME_ZONE = "Australia/Sydney";
const DAY_MS = 86_400_000;

const TRACKED_ACTIONS = {
  project_created: "Project created",
  module_created: "Paper created",
  task_created: "Task created",
  task_completed: "Task completed",
  note_created: "Note created",
  conference_created: "Conference entry created",
};

const weeklyColumns = [
  { key: "week_start", label: "Week starting Monday" },
  { key: "observed_from", label: "First date in range" },
  { key: "observed_through", label: "Last date in range" },
  { key: "signups", label: "First workspace joins" },
  { key: "active_users", label: "Active users" },
  { key: "page_visits", label: "Page visits" },
  { key: "tracked_actions", label: "Tracked actions" },
];

const featureColumns = [
  { key: "type", label: "Signal" },
  { key: "feature", label: "Feature" },
  { key: "users", label: "Unique users" },
  { key: "events", label: "Recorded events" },
];

const retentionColumns = [
  { key: "week_start", label: "First join week starting Monday" },
  { key: "signups", label: "First workspace joins" },
  { key: "returned_week_1", label: "Week 1 returned" },
  { key: "rate_week_1", label: "Week 1 retention" },
  { key: "returned_week_4", label: "Week 4 returned" },
  { key: "rate_week_4", label: "Week 4 retention" },
  { key: "returned_week_8", label: "Week 8 returned" },
  { key: "rate_week_8", label: "Week 8 retention" },
  { key: "returned_week_12", label: "Week 12 returned" },
  { key: "rate_week_12", label: "Week 12 retention" },
];

export function parseUsageReportArgs(argv, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const args = { days: 30, deidentified: false, workspaceIds: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const option = argv[index];
    switch (option) {
      case "--":
        break;
      case "--days":
      case "--out":
      case "--from":
      case "--through":
      case "--workspace": {
        const value = argv[++index];
        if (!value || value.startsWith("--")) {
          throw new Error(`${option} requires a value`);
        }
        if (option === "--workspace")
          args.workspaceIds.push(value.toLowerCase());
        else
          args[option.slice(2)] = option === "--days" ? Number(value) : value;
        break;
      }
      case "--deidentified":
        args.deidentified = true;
        break;
      case "--aggregate-only":
        args.aggregateOnly = true;
        break;
      case "--all-workspaces":
        args.allWorkspaces = true;
        break;
      default:
        throw new Error(`Unknown analytics report option ${option}`);
    }
  }

  if (!Number.isInteger(args.days) || args.days < 1 || args.days > 730) {
    throw new Error("--days must be a whole number from 1 to 730");
  }

  const hasScope = args.allWorkspaces || args.workspaceIds.length > 0;
  const hasDates = Boolean(args.from || args.through);
  if (!args.aggregateOnly) {
    if (hasScope || hasDates) {
      throw new Error(
        "Workspace scope and explicit dates require --aggregate-only",
      );
    }
    args.out ??= `usage-report-${now.toISOString().slice(0, 10)}`;
    return args;
  }

  if (args.deidentified) {
    throw new Error("Use --aggregate-only without --deidentified");
  }
  if (!hasScope || (args.allWorkspaces && args.workspaceIds.length > 0)) {
    throw new Error("Select a scope with --workspace UUID or --all-workspaces");
  }
  if (
    args.workspaceIds.some(
      (id) => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id),
    )
  ) {
    throw new Error("--workspace must be a workspace UUID");
  }
  args.workspaceIds = args.allWorkspaces
    ? null
    : [...new Set(args.workspaceIds)];

  if (hasDates) {
    if (!args.from || !args.through || argv.includes("--days")) {
      throw new Error(
        "Supply --from and --through together in place of --days",
      );
    }
    const from = parseDate(args.from);
    const through = parseDate(args.through);
    const days = (through - from) / DAY_MS + 1;
    if (days < 1 || days > 730 || args.through > today) {
      throw new Error(
        "Select an ordered date range of up to 730 days ending on or before today in Sydney",
      );
    }
  } else {
    args.through = today;
    args.from = new Date(parseDate(today) - (args.days - 1) * DAY_MS)
      .toISOString()
      .slice(0, 10);
  }
  args.out ??= `trial-usage-report-${today}`;
  return args;
}

function parseDate(value) {
  const timestamp = Date.parse(value);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(timestamp) ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    throw new Error("Report dates must be valid YYYY-MM-DD dates");
  }
  return timestamp;
}

export async function loadTrialUsage(client, args, generatedAt) {
  // Scope membership and events before matching them. Only aggregate counts and
  // recognized section or action keys leave the database.
  const {
    rows: [data],
  } = await client.query(
    `
    WITH params AS (
      SELECT $1::date AS from_day, $2::date AS through_day,
        $1::date::timestamp AT TIME ZONE '${TIME_ZONE}' AS starts_at,
        least(($2::date + 1)::timestamp AT TIME ZONE '${TIME_ZONE}', $4::timestamptz) AS ends_at
    ),
    selected_memberships AS (
      SELECT membership.tenant_id, membership.user_id, membership.joined_at
      FROM tenant_memberships membership
      JOIN users app_user ON app_user.id = membership.user_id
      WHERE ($3::uuid[] IS NULL OR membership.tenant_id = ANY($3::uuid[]))
        AND membership.joined_at IS NOT NULL AND app_user.external_auth_id IS NOT NULL
    ),
    first_joins AS (
      SELECT user_id, min(joined_at) AS joined_at
      FROM selected_memberships
      GROUP BY user_id
    ),
    signups AS (
      SELECT user_id, date_trunc('week', joined_at AT TIME ZONE '${TIME_ZONE}')::date AS week_start
      FROM first_joins, params
      WHERE joined_at >= starts_at AND joined_at < ends_at
    ),
    activity AS (
      SELECT event.user_id, event.name,
        date_trunc('week', event.created_at AT TIME ZONE '${TIME_ZONE}')::date AS week_start,
        CASE
          WHEN event.name <> 'page_view' THEN event.name
          WHEN event.page_key IS NULL THEN 'legacy_unclassified'
          WHEN event.page_key = ANY($5::text[]) THEN event.page_key
          ELSE 'other'
        END AS feature
      FROM analytics_events event
      JOIN selected_memberships membership
        ON membership.tenant_id = event.tenant_id AND membership.user_id = event.user_id
      CROSS JOIN params
      WHERE event.created_at >= greatest(starts_at, membership.joined_at)
        AND event.created_at < ends_at
        AND (event.name = 'page_view' OR event.name = ANY($6::text[]))
    ),
    weeks AS (
      SELECT week_start::date
      FROM params, generate_series(
        date_trunc('week', from_day::timestamp),
        date_trunc('week', through_day::timestamp), interval '1 week'
      ) AS series(week_start)
    ),
    weekly_signups AS (
      SELECT week_start, count(*)::int AS signups
      FROM signups GROUP BY week_start
    ),
    weekly_activity AS (
      SELECT week_start, count(DISTINCT user_id)::int AS active_users,
        count(*) FILTER (WHERE name = 'page_view')::int AS page_visits,
        count(*) FILTER (WHERE name <> 'page_view')::int AS tracked_actions
      FROM activity GROUP BY week_start
    ),
    weekly AS (
      SELECT weeks.week_start, greatest(weeks.week_start, params.from_day) AS observed_from,
        least(weeks.week_start + 6, params.through_day) AS observed_through,
        coalesce(weekly_signups.signups, 0) AS signups,
        coalesce(weekly_activity.active_users, 0) AS active_users,
        coalesce(weekly_activity.page_visits, 0) AS page_visits,
        coalesce(weekly_activity.tracked_actions, 0) AS tracked_actions
      FROM weeks CROSS JOIN params
      LEFT JOIN weekly_signups USING (week_start)
      LEFT JOIN weekly_activity USING (week_start)
    ),
    features AS (
      SELECT CASE WHEN name = 'page_view' THEN 'Page visit' ELSE 'Tracked action' END AS type,
        feature, count(DISTINCT user_id)::int AS users, count(*)::int AS events
      FROM activity GROUP BY type, feature
    ),
    activity_users_by_week AS (
      SELECT DISTINCT week_start, user_id FROM activity
    ),
    retention AS (
      SELECT signups.week_start, count(*)::int AS signups,
        CASE WHEN (signups.week_start + 14)::timestamp AT TIME ZONE '${TIME_ZONE}' <= params.ends_at
          THEN count(week_1.user_id)::int END AS returned_week_1,
        CASE WHEN (signups.week_start + 35)::timestamp AT TIME ZONE '${TIME_ZONE}' <= params.ends_at
          THEN count(week_4.user_id)::int END AS returned_week_4,
        CASE WHEN (signups.week_start + 63)::timestamp AT TIME ZONE '${TIME_ZONE}' <= params.ends_at
          THEN count(week_8.user_id)::int END AS returned_week_8,
        CASE WHEN (signups.week_start + 91)::timestamp AT TIME ZONE '${TIME_ZONE}' <= params.ends_at
          THEN count(week_12.user_id)::int END AS returned_week_12
      FROM signups CROSS JOIN params
      LEFT JOIN activity_users_by_week week_1
        ON week_1.user_id = signups.user_id AND week_1.week_start = signups.week_start + 7
      LEFT JOIN activity_users_by_week week_4
        ON week_4.user_id = signups.user_id AND week_4.week_start = signups.week_start + 28
      LEFT JOIN activity_users_by_week week_8
        ON week_8.user_id = signups.user_id AND week_8.week_start = signups.week_start + 56
      LEFT JOIN activity_users_by_week week_12
        ON week_12.user_id = signups.user_id AND week_12.week_start = signups.week_start + 84
      GROUP BY signups.week_start, params.ends_at
    )
    SELECT
      (SELECT count(*)::int FROM tenants WHERE id = ANY($3::uuid[])) AS selected_workspace_count,
      (SELECT count(DISTINCT user_id)::int FROM activity) AS active_users,
      coalesce((SELECT json_agg(weekly ORDER BY week_start) FROM weekly), '[]') AS weekly,
      coalesce((SELECT json_agg(features ORDER BY type, users DESC, events DESC, feature) FROM features), '[]') AS features,
      coalesce((SELECT json_agg(retention ORDER BY week_start) FROM retention), '[]') AS retention
  `,
    [
      args.from,
      args.through,
      args.workspaceIds,
      generatedAt,
      Object.keys(PAGE_LABELS),
      Object.keys(TRACKED_ACTIONS),
    ],
  );

  if (
    args.workspaceIds &&
    data.selected_workspace_count !== args.workspaceIds.length
  ) {
    throw new Error("One or more selected workspaces were not found");
  }
  return data;
}

function retentionRate(returned, signups) {
  return returned === null
    ? null
    : `${((returned / signups) * 100).toFixed(1)}%`;
}

export function renderTrialUsage({ args, data, generatedAt }) {
  const label = args.workspaceIds
    ? `${args.workspaceIds.length} selected workspace(s)`
    : "All workspaces";
  const features = data.features.map((row) => ({
    ...row,
    feature:
      row.type === "Page visit"
        ? PAGE_LABELS[row.feature]
        : TRACKED_ACTIONS[row.feature],
  }));
  const retention = data.retention.map((row) => ({
    ...row,
    rate_week_1: retentionRate(row.returned_week_1, row.signups),
    rate_week_4: retentionRate(row.returned_week_4, row.signups),
    rate_week_8: retentionRate(row.returned_week_8, row.signups),
    rate_week_12: retentionRate(row.returned_week_12, row.signups),
  }));
  const signups = data.weekly.reduce((total, row) => total + row.signups, 0);
  const html = renderUsageReportPage(
    "Flow trial usage report",
    `<p class="muted">${escapeHtml(args.from)} to ${escapeHtml(args.through)} · Australia/Sydney · ${escapeHtml(label)} · Generated ${escapeHtml(generatedAt)}</p>
<div class="cards"><div class="card"><strong>${signups}</strong>First workspace joins</div><div class="card"><strong>${data.active_users}</strong>Active users</div></div>
<h2>Weekly activity and first workspace joins</h2>${table(weeklyColumns, data.weekly)}
<h2>Feature usage</h2>${table(featureColumns, features)}
<h2>Retention by first workspace join</h2>${table(retentionColumns, retention)}
<section class="note"><strong>Workspace scope.</strong> The report covers all eligible members of the selected workspaces. First workspace joins count each linked app account on its earliest recorded join across those workspaces. Trial cohort membership and Supabase Auth account registrations are outside the scope of this report. Activity counts page visits and tracked product actions in those workspaces after a member joins. Each active user is counted once for each metric. Feature usage breaks down page visits by section and tracked actions by type.</section>
<section class="note"><strong>Reporting windows.</strong> Weeks start Monday in Sydney. Activity on the report day is counted through the generation time. Cohorts group first workspace joins within the selected dates by join week. Week 1 is the next calendar week after the join week. Weeks 4, 8, and 12 start that many Mondays after the join week. The retention rate is the share of the cohort with any activity in the return week. A dash in the summary or a blank in the CSV means the return week is still incomplete at the report cutoff. Historical counts reflect the events and memberships available when the report is generated.</section>`,
  );

  return {
    "trial-summary.html": html,
    "trial-weekly-activity.csv": toCsv(data.weekly, weeklyColumns),
    "trial-feature-usage.csv": toCsv(features, featureColumns),
    "trial-retention.csv": toCsv(retention, retentionColumns),
  };
}
