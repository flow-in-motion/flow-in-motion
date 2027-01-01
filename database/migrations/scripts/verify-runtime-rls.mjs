import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { verifyRosterSecurity } from "./verify-roster-security.mjs";
import { verifyFundingSecurity } from "./verify-funding-security.mjs";
import { verifyAccountDeletionSecurity } from "./verify-account-deletion-security.mjs";
import { connectionOptions, runtimeRole } from "./database-connection.mjs";

// Run only against the empty, fully migrated database created by ci-database.mjs.
const options = connectionOptions(process.env, "runtime");
assert(process.env.DB_CI_DISPOSABLE === "1" && options.host === "127.0.0.1" &&
  options.database.startsWith("flow_db_ci_") && options.user === runtimeRole,
"Runtime RLS checks require the disposable loopback CI database and runtime login");

const client = new pg.Client(options);
const query = (sql, params) => client.query(sql, params);

async function context(user, tenant) {
  await query(`SELECT set_config('app.current_user_id', $1, true),
                      set_config('app.current_tenant_id', $2, true)`, [user, tenant]);
}

async function denied(sql, params) {
  // A rejected statement aborts the transaction until the savepoint is restored.
  await query("SAVEPOINT permission_check");
  await assert.rejects(query(sql, params), { code: "42501" }, sql);
  await query("ROLLBACK TO SAVEPOINT permission_check");
  await query("RELEASE SAVEPOINT permission_check");
}

async function fixture() {
  const user = randomUUID();
  const tenant = randomUUID();
  await context(user, tenant);
  await query("INSERT INTO public.users (id, email, display_name) VALUES ($1, $2, 'Synthetic user')",
    [user, user + "@example.invalid"]);
  await query("INSERT INTO public.tenants (id, owner_user_id, name, slug) VALUES ($1, $2, 'Synthetic workspace', $3)",
    [tenant, user, tenant]);
  const { rows: [project] } = await query(
    "INSERT INTO public.projects (tenant_id, user_id, title) VALUES ($1, $2, 'Synthetic project') RETURNING id",
    [tenant, user]);
  const { rows: [person] } = await query(
    "INSERT INTO public.hdr_people (tenant_id, owner_user_id, name) VALUES ($1, $2, 'Synthetic student') RETURNING id",
    [tenant, user]);
  return { user, tenant, project: project.id, person: person.id };
}

async function verifyIsolation() {
  const { rows: [identity] } = await query(`
    SELECT session_user AS login, current_user AS role, current_database() AS database,
           EXISTS (SELECT FROM public.users) AS populated
  `);
  assert.deepEqual(identity, { login: runtimeRole, role: runtimeRole, database: options.database, populated: false });

  const first = await fixture();
  const second = await fixture();
  const people = "SELECT id FROM public.hdr_people";
  const projects = "SELECT id FROM public.projects";
  const update = "UPDATE public.hdr_people SET name = 'Edited' WHERE id = $1";
  const lookup = "SELECT id FROM public.work_time_hdr_target($1)";
  for (const [actor, other] of [[first, second], [second, first]]) {
    await context(actor.user, actor.tenant);
    assert.deepEqual((await query(projects)).rows, [{ id: actor.project }]);
    assert.deepEqual((await query(people)).rows, [{ id: actor.person }]);
    assert.equal((await query(update, [actor.person])).rowCount, 1);
    assert.equal((await query(update, [other.person])).rowCount, 0);
    assert.equal((await query("DELETE FROM public.hdr_people WHERE id = $1", [other.person])).rowCount, 0);
    await denied("UPDATE public.hdr_people SET owner_user_id = $1 WHERE id = $2", [other.user, actor.person]);
    const insert = "INSERT INTO public.hdr_people (tenant_id, owner_user_id, name) VALUES ($1, $2, 'Denied')";
    await denied(insert, [actor.tenant, other.user]);
    await denied(insert, [other.tenant, actor.user]);

    // Both predicates matter. The timer helper intentionally resolves only the
    // caller's own student even outside the active workspace (migration 0105).
    await context(actor.user, other.tenant);
    assert.equal((await query(people)).rowCount, 0);
    assert.deepEqual((await query(lookup, [actor.person])).rows, [{ id: actor.person }]);
    assert.equal((await query(lookup, [other.person])).rowCount, 0);
  }

  await context("", "");
  assert.equal((await query(projects)).rowCount, 0);
  assert.equal((await query(people)).rowCount, 0);
  assert.equal((await query(lookup, [first.person])).rowCount, 0);
  await denied("SELECT 1 FROM public.usage_daily_snapshots");
  await denied("SELECT 1 FROM public.usage_weekly_snapshots");
}

try {
  await client.connect();
  for (const verify of [verifyIsolation, verifyRosterSecurity, verifyFundingSecurity, verifyAccountDeletionSecurity]) {
    await query("BEGIN");
    try {
      await verify(client);
    } finally {
      await query("ROLLBACK");
    }
  }
  assert.equal((await query("SELECT 1 FROM public.users LIMIT 1")).rowCount, 0, "Fixtures must roll back");
  console.log("Runtime isolation, roster, funding and account deletion policies, timer lookup and snapshot access verified.");
} finally {
  await client.end();
}
