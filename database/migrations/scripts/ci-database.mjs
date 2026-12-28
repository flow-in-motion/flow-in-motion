import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { bootstrapRoles } from "./bootstrap-roles.mjs";
import { migrationRole, platformRoles, runtimeRole } from "./database-connection.mjs";
import { ledger, readAppliedMigrations, readMigrationHistory } from "./migration-history.mjs";
import { verifyInvitationConcurrency } from "./verify-invitation-concurrency.mjs";
import { verifyAccountDeletionConcurrency } from "./verify-account-deletion-security.mjs";
import { countRows, seedLegacyRows, verifyLegacyRows } from "./verify-legacy-upgrade.mjs";
import { verifyPaperIntegrity } from "./verify-paper-integrity.mjs";
import { runMigrations } from "./run-migrations.mjs";

const url = new URL(process.env.FLOW_DB_CI_ADMIN_URL ?? "about:blank");
assert(url.protocol === "postgresql:" && url.hostname === "127.0.0.1" &&
  url.pathname === "/postgres" && url.port && !url.search && !url.hash && url.username,
"FLOW_DB_CI_ADMIN_URL must point to the postgres database of a disposable loopback cluster");
const adminOptions = {
  host: url.hostname,
  port: Number(url.port),
  user: decodeURIComponent(url.username),
  password: decodeURIComponent(url.password),
  database: "postgres",
  ssl: false,
  connectionTimeoutMillis: 10_000,
};
const suffix = randomUUID().replace(/-/g, "");
const passwords = { migration: randomUUID(), runtime: randomUUID() };
const allRoles = [migrationRole, runtimeRole, ...platformRoles];
const databases = [];
const admin = new pg.Client(adminOptions);
let createdRoles = false;

async function useClient(options, operation) {
  const client = new pg.Client(options);
  try {
    await client.connect();
    return await operation(client);
  } finally {
    await client.end();
  }
}

async function createDatabase(label) {
  const database = `flow_db_ci_${label}_${suffix}`;
  await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
  databases.push(database);
  await useClient({ ...adminOptions, database }, async (client) => {
    await bootstrapRoles(client, passwords, { local: true });
    createdRoles = true;
    await bootstrapRoles(client, passwords, { local: true });
  });
  return { ...adminOptions, database, user: migrationRole, password: passwords.migration };
}

function verify(script, database, ...args) {
  const run = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), ...args], {
    stdio: "inherit",
    env: {
      ...process.env,
      DB_CI_DISPOSABLE: "1",
      POSTGRES_DB: database,
      POSTGRES_MIGRATION_HOST: adminOptions.host,
      POSTGRES_MIGRATION_PORT: String(adminOptions.port),
      POSTGRES_MIGRATION_SSL_MODE: "disable",
      POSTGRES_MIGRATION_USER: migrationRole,
      POSTGRES_MIGRATION_PASSWORD: passwords.migration,
      POSTGRES_HOST: adminOptions.host,
      POSTGRES_PORT: String(adminOptions.port),
      POSTGRES_SSL_MODE: "disable",
      POSTGRES_RUNTIME_USER: runtimeRole,
      POSTGRES_RUNTIME_PASSWORD: passwords.runtime,
    },
  });
  if (run.error) throw run.error;
  assert.equal(run.status, 0, `${script} failed`);
}

async function exerciseFreshDatabase(history) {
  const options = await createDatabase("fresh");
  await useClient(options, async (client) => {
    assert.equal(await runMigrations(client, history, "plan", () => {}), history.length);
    assert.equal(await runMigrations(client, history, "rehearse"), history.length);
    assert.equal(await readAppliedMigrations(client, history), 0);
    const { rows: [state] } = await client.query("SELECT to_regclass('public.users') IS NULL AS empty");
    assert(state.empty, "Rehearsal must leave no application tables");
    assert.equal(await runMigrations(client, history, "apply"), history.length);
    assert.equal(await runMigrations(client, history, "apply"), 0);
    assert.equal(await readAppliedMigrations(client, history), history.length);
  });

  verify("./verify-database.mjs", options.database, "--empty");
  verify("./verify-runtime-rls.mjs", options.database);

  async function connectRuntime() {
    const client = new pg.Client({ ...options, user: runtimeRole, password: passwords.runtime });
    await client.connect();
    return client;
  }
  await verifyInvitationConcurrency(connectRuntime);
  await verifyAccountDeletionConcurrency(connectRuntime);
  await verifyPaperIntegrity(connectRuntime);
}

async function exerciseUpgrade(history) {
  const options = await createDatabase("upgrade");
  // The last migration on main before the trial release.
  const released = history.findIndex(({ tag }) => tag === "0112_ethics_application_data_sharing");
  assert(released >= 0, "Missing released migration baseline");
  const baseline = history.slice(0, released + 1);
  const pending = history.slice(baseline.length);
  const head = history.at(-1);
  const email = "migration-fixture@example.invalid";
  const adminTarget = { ...adminOptions, database: options.database };
  let legacy;
  await useClient(options, async (client) => {
    await runMigrations(client, baseline, "apply");
    await client.query("INSERT INTO public.users (email, display_name) VALUES ($1, 'Migration fixture')", [email]);
    legacy = await useClient(adminTarget, seedLegacyRows);
    await client.query(`UPDATE ${ledger} SET hash = 'changed' WHERE created_at = $1`, [baseline.at(-1).when]);
    await assert.rejects(runMigrations(client, history, "apply"), /ledger diverges/);
    await client.query(`UPDATE ${ledger} SET hash = $1 WHERE created_at = $2`,
      [baseline.at(-1).hash, baseline.at(-1).when]);

    const probe = "public.flow_db_ci_rollback_probe";
    const broken = {
      ...head,
      statements: [...head.statements, `CREATE TABLE ${probe} (id integer)`, "SELECT 1 / 0"],
    };
    await assert.rejects(runMigrations(client, [...history.slice(0, -1), broken], "apply"), /22012/);
    assert.equal(await readAppliedMigrations(client, history), baseline.length);
    const { rows: [state] } = await client.query("SELECT to_regclass($1) IS NULL AS absent", [probe]);
    assert(state.absent, "Failed migration must roll back DDL");
    const commits = [...history.slice(0, -1), { ...head, statements: [`CREATE TABLE ${probe} (id integer); COMMIT;`] }];
    await assert.rejects(runMigrations(client, commits, "apply"), /Transaction control is reserved/);
  });

  const results = await Promise.all([
    useClient(options, (client) => runMigrations(client, history, "apply")),
    useClient(options, (client) => runMigrations(client, history, "apply")),
  ]);
  assert.deepEqual(results.sort((a, b) => a - b), [0, pending.length], "Concurrent migration runners must serialize");
  await useClient(options, async (client) => {
    assert.equal(await readAppliedMigrations(client, history), history.length);
    const { rows } = await client.query("SELECT display_name FROM public.users WHERE email = $1", [email]);
    assert.deepEqual(rows, [{ display_name: "Migration fixture" }]);
  });
  assert.deepEqual(await useClient(adminTarget, countRows), legacy.counts, "The upgrade must retain every stored row");
  await useClient({ ...options, user: runtimeRole, password: passwords.runtime },
    (client) => verifyLegacyRows(client, legacy));
  verify("./verify-database.mjs", options.database);
  console.log("Upgrade from 0112, legacy access, data preservation, concurrency, drift rejection and failure rollback passed.");
}

try {
  const history = await readMigrationHistory();
  assert(history.length >= 2, "Upgrade validation requires a migration baseline and head");
  await admin.connect();
  await admin.query("SELECT pg_advisory_lock(176964311, 2)");
  const { rows } = await admin.query("SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[])", [allRoles]);
  assert.equal(rows.length, 0, "CI requires a disposable PostgreSQL cluster with no application or provider roles");
  await exerciseFreshDatabase(history);
  await exerciseUpgrade(history);
} finally {
  try {
    for (const database of databases.reverse()) await admin.query(`DROP DATABASE ${database}`);
    if (createdRoles) await admin.query(`DROP ROLE ${allRoles.join(", ")}`);
    if (databases.length) {
      const { rows } = await admin.query("SELECT datname FROM pg_database WHERE datname = ANY($1::text[])", [databases]);
      assert.equal(rows.length, 0, "CI databases must be removed");
      console.log("Disposable databases and roles removed.");
    }
  } finally {
    await admin.end();
  }
}
