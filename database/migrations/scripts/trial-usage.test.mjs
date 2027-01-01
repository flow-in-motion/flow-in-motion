import assert from "node:assert/strict";
import test from "node:test";
import pg from "pg";
import {
  loadTrialUsage,
  parseUsageReportArgs,
  renderTrialUsage,
} from "./trial-usage.mjs";

const workspaceA = "11111111-1111-4111-8111-111111111111";
const workspaceB = "22222222-2222-4222-8222-222222222222";
const workspaceOutside = "33333333-3333-4333-8333-333333333333";
const generatedAt = "2027-02-07T13:30:00.000Z";
const now = new Date(generatedAt);

test("requires an explicit aggregate scope and resolves default dates in Sydney", () => {
  assert.throws(
    () => parseUsageReportArgs(["--aggregate-only"], now),
    /Select a scope/,
  );
  assert.throws(
    () =>
      parseUsageReportArgs(
        ["--aggregate-only", "--all-workspaces", "--workspace", workspaceA],
        now,
      ),
    /Select a scope/,
  );
  assert.throws(
    () => parseUsageReportArgs(["--workspace", workspaceA], now),
    /require --aggregate-only/,
  );
  assert.throws(
    () =>
      parseUsageReportArgs(
        [
          "--aggregate-only",
          "--all-workspaces",
          "--from",
          "2027-02-30",
          "--through",
          "2027-02-08",
        ],
        now,
      ),
    /valid YYYY-MM-DD/,
  );

  const args = parseUsageReportArgs(
    [
      "--",
      "--aggregate-only",
      "--workspace",
      workspaceA,
      "--workspace",
      workspaceA,
      "--days",
      "2",
    ],
    now,
  );
  assert.deepEqual(args.workspaceIds, [workspaceA]);
  assert.equal(args.from, "2027-02-07");
  assert.equal(args.through, "2027-02-08");
  assert.equal(
    parseUsageReportArgs(["--deidentified"], now).out,
    "usage-report-2027-02-07",
  );
});

const port = process.env.TRIAL_USAGE_TEST_POSTGRES_PORT;
test(
  "aggregates scoped activity and distinguishes incomplete weeks from zero retention",
  { skip: !port },
  async () => {
    const client = new pg.Client({
      host: "127.0.0.1",
      port: Number(port),
      user: "postgres",
      database: "postgres",
    });
    await client.connect();
    try {
      await client.query(`
      CREATE TEMP TABLE tenants (id uuid PRIMARY KEY);
      CREATE TEMP TABLE users (id int PRIMARY KEY, external_auth_id text);
      CREATE TEMP TABLE tenant_memberships (tenant_id uuid, user_id int, joined_at timestamptz);
      CREATE TEMP TABLE analytics_events (tenant_id uuid, user_id int, created_at timestamptz, name text, page_key text);
      INSERT INTO tenants VALUES ('${workspaceA}'), ('${workspaceB}'), ('${workspaceOutside}');
      INSERT INTO users VALUES (1, 'synthetic-1'), (2, 'synthetic-2'), (3, NULL), (4, 'synthetic-4'), (5, 'synthetic-5');
      INSERT INTO tenant_memberships VALUES
        ('${workspaceA}', 1, '2027-01-03 13:00Z'),
        ('${workspaceB}', 1, '2027-01-04 10:00Z'),
        ('${workspaceOutside}', 1, '2026-12-30 10:00Z'),
        ('${workspaceA}', 2, '2027-01-05 10:00Z'),
        ('${workspaceOutside}', 2, '2027-01-05 10:00Z'),
        ('${workspaceA}', 3, '2027-01-05 10:00Z'),
        ('${workspaceA}', 4, '2027-01-19 10:00Z'),
        ('${workspaceA}', 5, '2027-02-01 10:00Z');
      INSERT INTO analytics_events VALUES
        ('${workspaceA}', 1, '2027-01-03 12:59:59Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 1, '2027-01-03 13:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 1, '2027-01-11 00:00Z', 'page_view', 'papers'),
        ('${workspaceB}', 1, '2027-01-11 00:00Z', 'page_view', 'papers'),
        ('${workspaceA}', 1, '2027-01-11 10:00Z', 'page_view', NULL),
        ('${workspaceA}', 1, '2027-01-31 13:00Z', 'task_completed', 'dashboard'),
        ('${workspaceA}', 1, '2027-02-07 13:31Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 2, '2027-01-05 11:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 2, '2027-01-11 11:00Z', 'client_error', 'dashboard'),
        ('${workspaceOutside}', 2, '2027-01-11 11:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 3, '2027-01-05 11:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 4, '2027-01-19 11:00Z', 'page_view', 'private_category'),
        ('${workspaceA}', 5, '2027-02-01 10:00Z', 'client_error', 'dashboard'),
        ('${workspaceA}', 2, '2027-02-28 12:59:59Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 1, '2027-02-28 13:00Z', 'page_view', 'papers'),
        ('${workspaceB}', 1, '2027-02-28 13:00Z', 'task_completed', 'dashboard'),
        ('${workspaceA}', 2, '2027-03-07 13:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 1, '2027-03-28 13:00Z', 'client_error', 'dashboard'),
        ('${workspaceOutside}', 1, '2027-03-28 13:00Z', 'page_view', 'dashboard'),
        ('${workspaceA}', 2, '2027-04-04 13:59:59Z', 'task_completed', 'dashboard'),
        ('${workspaceA}', 1, '2027-04-04 14:00Z', 'page_view', 'dashboard');
    `);

      const args = parseUsageReportArgs(
        [
          "--aggregate-only",
          "--workspace",
          workspaceA,
          "--workspace",
          workspaceB,
          "--from",
          "2027-01-04",
          "--through",
          "2027-02-08",
        ],
        now,
      );
      const data = await loadTrialUsage(client, args, generatedAt);
      assert.equal(data.active_users, 3);
      assert.deepEqual(
        data.weekly.map(
          ({ signups, active_users, page_visits, tracked_actions }) => [
            signups,
            active_users,
            page_visits,
            tracked_actions,
          ],
        ),
        [
          [2, 2, 2, 0],
          [0, 1, 3, 0],
          [1, 1, 1, 0],
          [0, 0, 0, 0],
          [1, 1, 0, 1],
          [0, 0, 0, 0],
        ],
      );
      assert.deepEqual(data.retention, [
        {
          week_start: "2027-01-04",
          signups: 2,
          returned_week_1: 1,
          returned_week_4: 1,
          returned_week_8: null,
          returned_week_12: null,
        },
        {
          week_start: "2027-01-18",
          signups: 1,
          returned_week_1: 0,
          returned_week_4: null,
          returned_week_8: null,
          returned_week_12: null,
        },
        {
          week_start: "2027-02-01",
          signups: 1,
          returned_week_1: null,
          returned_week_4: null,
          returned_week_8: null,
          returned_week_12: null,
        },
      ]);
      assert.deepEqual(
        data.features.find(({ feature }) => feature === "papers"),
        {
          type: "Page visit",
          feature: "papers",
          users: 1,
          events: 2,
        },
      );
      const files = renderTrialUsage({ args, data, generatedAt });
      assert.match(files["trial-retention.csv"], /"1","50.0%","1","50.0%"/);
      assert.match(files["trial-retention.csv"], /"0","0.0%","",""/);
      assert.match(
        files["trial-feature-usage.csv"],
        /Older activity \(unclassified\)/,
      );
      for (const contents of Object.values(files)) {
        assert.doesNotMatch(
          contents,
          new RegExp(
            `${workspaceA}|${workspaceB}|${workspaceOutside}|synthetic-|private_category`,
          ),
        );
      }

      const allWorkspaces = await loadTrialUsage(
        client,
        { ...args, workspaceIds: null },
        generatedAt,
      );
      assert.equal(allWorkspaces.retention[0].signups, 1);
      assert.equal(allWorkspaces.retention[0].returned_week_1, 1);

      const week8Args = { ...args, through: "2027-03-08" };
      const incompleteWeek8 = await loadTrialUsage(
        client,
        week8Args,
        "2027-03-07T12:59:59.999Z",
      );
      assert.equal(incompleteWeek8.retention[0].returned_week_8, null);
      const completeWeek8 = await loadTrialUsage(
        client,
        week8Args,
        "2027-03-07T13:00:00.000Z",
      );
      assert.equal(completeWeek8.retention[0].returned_week_8, 1);
      assert.equal(completeWeek8.retention[0].returned_week_12, null);

      // Sydney's UTC offset changes during this cohort's week 12.
      const week12Args = { ...args, through: "2027-04-04" };
      const incompleteWeek12 = await loadTrialUsage(
        client,
        week12Args,
        "2027-04-04T13:59:59.999Z",
      );
      assert.equal(incompleteWeek12.retention[0].returned_week_12, null);
      const week12GeneratedAt = "2027-04-05T00:00:00.000Z";
      const completeWeek12 = await loadTrialUsage(
        client,
        week12Args,
        week12GeneratedAt,
      );
      assert.deepEqual(
        completeWeek12.retention.map(
          ({ returned_week_8, returned_week_12 }) => [
            returned_week_8,
            returned_week_12,
          ],
        ),
        [
          [1, 1],
          [0, null],
          [0, null],
        ],
      );
      const completedFiles = renderTrialUsage({
        args: week12Args,
        data: completeWeek12,
        generatedAt: week12GeneratedAt,
      });
      const [header, january4, january18] =
        completedFiles["trial-retention.csv"].split("\n");
      assert.match(
        header,
        /"First workspace joins".*"Week 8 returned","Week 8 retention","Week 12 returned","Week 12 retention"$/,
      );
      assert.match(january4, /"1","50.0%","1","50.0%"$/);
      assert.match(january18, /"0","0.0%","",""$/);
      assert.match(completedFiles["trial-summary.html"], /Week 12 retention/);
      assert.match(
        completedFiles["trial-summary.html"],
        /Trial cohort membership and Supabase Auth account registrations are outside the scope of this report/,
      );

      await assert.rejects(
        loadTrialUsage(
          client,
          {
            ...args,
            workspaceIds: ["44444444-4444-4444-8444-444444444444"],
          },
          generatedAt,
        ),
        /selected workspaces were not found/,
      );
    } finally {
      await client.end();
    }
  },
);
