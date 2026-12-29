import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { bootstrapRoles } from '../../database/migrations/scripts/bootstrap-roles.mjs';
import { migrationRole, runtimeRole } from '../../database/migrations/scripts/database-connection.mjs';
import { readMigrationHistory } from '../../database/migrations/scripts/migration-history.mjs';
import { runMigrations } from '../../database/migrations/scripts/run-migrations.mjs';
import { databaseSettings, initializeMarker } from './database.mjs';
import { resetStagingFixtures } from './fixtures.mjs';
import { approvedStagingTarget, fixtureEmail, fixtureRoles, loadStagingEnv } from './target.mjs';

const targetEnv = {
  FLOW_STAGING_PROJECT_REF: 'aaaaaaaaaaaaaaaaaaaa',
  FLOW_PRODUCTION_PROJECT_REF: 'bbbbbbbbbbbbbbbbbbbb',
  FLOW_STAGING_FREE_ORG_ID: 'cccccccccccccccccccc',
  FLOW_STAGING_APPROVED_TARGET: 'cccccccccccccccccccc/aaaaaaaaaaaaaaaaaaaa',
};
const target = approvedStagingTarget(targetEnv);

test('the staging guard rejects the known production ref even with replacement approval', () => {
  const production = 'xetrfbjblunoygvenubw';
  assert.throws(() => approvedStagingTarget({
    ...targetEnv,
    FLOW_STAGING_PROJECT_REF: production,
    FLOW_STAGING_APPROVED_TARGET: `${target.orgId}/${production}`,
  }), /distinct Supabase project/);
  assert.throws(() => approvedStagingTarget({ ...targetEnv, FLOW_STAGING_APPROVED_TARGET: '' }), /Verify the dedicated Free/);
  assert.throws(() => loadStagingEnv('.env'), /explicit .env.staging.local/);
});

test('staging database routing derives login suffixes, transport, and TLS from the approved target', () => {
  const values = {
    FLOW_STAGING_POOLER_HOST: 'aws-0-ap-southeast-1.pooler.supabase.com',
    FLOW_STAGING_POSTGRES_CA: '-----BEGIN CERTIFICATE-----\nsample\n-----END CERTIFICATE-----',
    FLOW_STAGING_MIGRATION_PASSWORD: 'synthetic migration test password',
    FLOW_STAGING_RUNTIME_PASSWORD: 'synthetic runtime test password',
    POSTGRES_BOOTSTRAP_USER: 'postgres.unrelated',
    POSTGRES_HOST: 'prod.example.com',
    POSTGRES_RUNTIME_USER: 'postgres.unrelated',
    POSTGRES_SSL_MODE: 'disable',
  };
  const settings = databaseSettings(values, target, 'verify');
  assert.equal(settings.POSTGRES_HOST, values.FLOW_STAGING_POOLER_HOST);
  assert.equal(settings.POSTGRES_RUNTIME_USER, `${runtimeRole}.${target.ref}`);
  assert.equal(settings.POSTGRES_MIGRATION_USER, `${migrationRole}.${target.ref}`);
  assert.equal(settings.POSTGRES_MIGRATION_PORT, '5432');
  assert.equal(settings.POSTGRES_PORT, '6543');
  assert.equal(settings.POSTGRES_SSL_MODE, 'verify-full');
  assert.throws(() => databaseSettings({ ...values, FLOW_STAGING_POOLER_HOST: '127.0.0.1' }, target, 'verify'), /shared pooler/);
});

const localUrl = process.env.FLOW_STAGING_LOCAL_TEST_URL;
test('fresh staging claim, full migration and repeatable, bounded fixture reset', { skip: !localUrl }, async () => {
  const url = new URL(localUrl);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/postgres');
  assert.equal(url.username, 'postgres');
  assert.ok(url.port && !url.search && !url.hash, 'Use a clean disposable loopback cluster');

  const require = createRequire(new URL('../../database/migrations/package.json', import.meta.url));
  const { Client } = require('pg');
  const settings = {
    user: 'postgres', password: decodeURIComponent(url.password), host: url.hostname,
    port: Number(url.port), database: 'postgres', ssl: false, connectionTimeoutMillis: 5_000,
  };
  const admin = new Client(settings);
  const database = `flow_staging_test_${randomUUID().replaceAll('-', '')}`;
  let bootstrap;
  let migration;
  let runtime;
  let created = false;
  let authSchemaCreated = false;
  let markerCreated = false;
  let rolesCreated = false;
  try {
    await admin.connect();
    const { rowCount } = await admin.query(`SELECT FROM pg_roles WHERE rolname = ANY($1)`,
      [[migrationRole, runtimeRole, 'anon', 'authenticated', 'service_role']]);
    assert.equal(rowCount, 0, 'The disposable cluster must start without application or provider roles');
    await admin.query('CREATE SCHEMA auth');
    authSchemaCreated = true;
    await admin.query('CREATE TABLE auth.users (id uuid PRIMARY KEY)');
    await admin.query('INSERT INTO auth.users VALUES ($1)', [randomUUID()]);
    await assert.rejects(initializeMarker(admin, target), /empty Supabase project/);
    await admin.query('DELETE FROM auth.users');
    assert.equal(await initializeMarker(admin, target), true);
    markerCreated = true;
    assert.equal(await initializeMarker(admin, target), false);
    await assert.rejects(initializeMarker(admin, { ...target, ref: 'dddddddddddddddddddd' }), /staging marker/);

    await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
    created = true;
    const passwords = { migration: randomUUID(), runtime: randomUUID() };
    bootstrap = new Client({ ...settings, database });
    await bootstrap.connect();
    await bootstrapRoles(bootstrap, passwords, { local: true });
    rolesCreated = true;
    migration = new Client({ ...settings, database, user: migrationRole, password: passwords.migration });
    await migration.connect();
    const history = await readMigrationHistory();
    const quiet = () => {};
    assert.equal(await runMigrations(migration, history, 'apply', quiet), history.length);
    assert.equal(await runMigrations(migration, history, 'apply', quiet), 0);

    const authUsers = Object.fromEntries(fixtureRoles.map((role) => [role, { id: randomUUID(), email: fixtureEmail(role) }]));
    const first = await resetStagingFixtures({ client: migration, authUsers });
    await migration.query(`UPDATE tasks SET title = 'Changed during QA' WHERE id = $1`, [first.taskId]);
    const separateProject = randomUUID();
    await migration.query(`INSERT INTO tenants (name, slug, owner_user_id)
      VALUES ('Independent synthetic workspace', 'independent-synthetic', $1)`, [first.internalUsers.outsider]);
    await migration.query(`INSERT INTO projects (id, user_id, tenant_id, title)
      SELECT $1, $2, id, 'Independent synthetic project' FROM tenants WHERE slug = 'independent-synthetic'`,
    [separateProject, first.internalUsers.outsider]);

    const second = await resetStagingFixtures({ client: migration, authUsers });
    assert.deepEqual(second, first);
    const { rows: [state] } = await migration.query(`
      SELECT (SELECT title FROM tasks WHERE id = $1) AS task,
             (SELECT title FROM projects WHERE id = $2) AS independent,
             (SELECT count(*)::int FROM tenant_memberships WHERE tenant_id = $3) AS membership_count`,
    [first.taskId, separateProject, first.tenantId]);
    assert.deepEqual(state, {
      task: '[Staging fixture] Owner task', independent: 'Independent synthetic project', membership_count: 2,
    });

    runtime = new Client({ ...settings, database, user: runtimeRole, password: passwords.runtime });
    await runtime.connect();
    for (const role of fixtureRoles) {
      await runtime.query('BEGIN READ ONLY');
      await runtime.query(`SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true)`,
        [second.internalUsers[role], second.tenantId]);
      const { rows } = await runtime.query('SELECT id FROM tasks WHERE id = $1', [second.taskId]);
      assert.equal(rows.length, role === 'owner' ? 1 : 0, `Private task access for ${role}`);
      await runtime.query('ROLLBACK');
    }

    await migration.query(`UPDATE tenants SET owner_user_id = $1 WHERE id = $2`, [first.internalUsers.outsider, first.tenantId]);
    await assert.rejects(resetStagingFixtures({ client: migration, authUsers }), { code: '23505' });
    const retained = await migration.query('SELECT owner_user_id FROM tenants WHERE id = $1', [first.tenantId]);
    assert.equal(retained.rows[0].owner_user_id, first.internalUsers.outsider);
  } finally {
    await runtime?.end();
    await migration?.end();
    await bootstrap?.end();
    if (created) await admin.query(`DROP DATABASE ${database}`);
    if (rolesCreated) await admin.query(`DROP ROLE ${migrationRole}, ${runtimeRole}, anon, authenticated, service_role`);
    if (markerCreated) await admin.query('DROP SCHEMA flow_staging_guard CASCADE');
    if (authSchemaCreated) await admin.query('DROP SCHEMA auth CASCADE');
    await admin.end();
  }
});
