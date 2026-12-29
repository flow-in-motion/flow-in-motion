import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { bootstrapRoles } from '../../database/migrations/scripts/bootstrap-roles.mjs';
import { connectionOptions, migrationRole, runtimeRole } from '../../database/migrations/scripts/database-connection.mjs';
import { readMigrationHistory } from '../../database/migrations/scripts/migration-history.mjs';
import { runMigrations } from '../../database/migrations/scripts/run-migrations.mjs';
import { resetStagingFixtures } from './fixtures.mjs';
import { approvedStagingTarget, fixtureEmail, fixturePassword, fixtureRoles, fixtureTag, loadStagingEnv, requiredSetting } from './target.mjs';

const require = createRequire(new URL('../../database/migrations/package.json', import.meta.url));
const { Client } = require('pg');
const verifyScript = fileURLToPath(new URL('../../database/migrations/scripts/verify-database.mjs', import.meta.url));
const marker = 'flow_staging_guard.target';

export function databaseSettings(env, target, command) {
  const host = requiredSetting(env, 'FLOW_STAGING_POOLER_HOST');
  if (!/^aws-[0-9]+-[a-z0-9]+(?:-[a-z0-9]+)+\.pooler\.supabase\.com$/.test(host)) {
    throw new Error('Use the dedicated Free project’s Supabase shared pooler hostname');
  }
  const ca = requiredSetting(env, 'FLOW_STAGING_POSTGRES_CA');
  if (!ca.startsWith('-----BEGIN CERTIFICATE-----')) throw new Error('Supply the staging PostgreSQL CA certificate');
  const migration = requiredSetting(env, 'FLOW_STAGING_MIGRATION_PASSWORD');
  const runtime = requiredSetting(env, 'FLOW_STAGING_RUNTIME_PASSWORD');
  const bootstrap = command === 'setup' ? requiredSetting(env, 'FLOW_STAGING_BOOTSTRAP_PASSWORD') : undefined;
  const passwords = [migration, runtime, ...(bootstrap ? [bootstrap] : [])];
  if (new Set(passwords).size !== passwords.length || passwords.some((password) => password.length < 20)) {
    throw new Error('Use distinct staging database passwords of at least 20 characters');
  }

  // Build every username, port, host, and TLS setting. Generic POSTGRES_* input is ignored.
  return {
    POSTGRES_DB: 'postgres',
    POSTGRES_BOOTSTRAP_HOST: host,
    POSTGRES_BOOTSTRAP_PORT: '5432',
    POSTGRES_BOOTSTRAP_USER: `postgres.${target.ref}`,
    POSTGRES_BOOTSTRAP_PASSWORD: bootstrap,
    POSTGRES_BOOTSTRAP_SSL_MODE: 'verify-full',
    POSTGRES_BOOTSTRAP_SSL_CA: ca,
    POSTGRES_MIGRATION_HOST: host,
    POSTGRES_MIGRATION_PORT: '5432',
    POSTGRES_MIGRATION_USER: `${migrationRole}.${target.ref}`,
    POSTGRES_MIGRATION_PASSWORD: migration,
    POSTGRES_MIGRATION_SSL_MODE: 'verify-full',
    POSTGRES_MIGRATION_SSL_CA: ca,
    POSTGRES_HOST: host,
    POSTGRES_PORT: '6543',
    POSTGRES_RUNTIME_USER: `${runtimeRole}.${target.ref}`,
    POSTGRES_RUNTIME_PASSWORD: runtime,
    POSTGRES_SSL_MODE: 'verify-full',
    POSTGRES_SSL_CA: ca,
  };
}

async function usingClient(settings, purpose, run) {
  const client = new Client(connectionOptions(settings, purpose));
  try {
    await client.connect();
    return await run(client);
  } finally {
    await client.end();
  }
}

async function withStagingLock(client, run) {
  await client.query("SET lock_timeout = '10s'");
  await client.query('SELECT pg_advisory_lock(176964311, 2)');
  try {
    return await run();
  } finally {
    await client.query('SELECT pg_advisory_unlock(176964311, 2)');
    await client.query('RESET lock_timeout');
  }
}

async function checkMarker(client, target) {
  const { rows } = await client.query(`SELECT organization_id, project_ref FROM ${marker}`);
  if (rows.length !== 1 || rows[0].organization_id !== target.orgId || rows[0].project_ref !== target.ref) {
    throw new Error('The database staging marker does not match the approved Free target');
  }
}

export async function initializeMarker(client, target) {
  await client.query('BEGIN');
  try {
    const { rows: [identity] } = await client.query(`
      SELECT current_user = 'postgres' AND current_database() = 'postgres' AS expected,
             to_regclass('${marker}') IS NOT NULL AS marked
    `);
    if (!identity.expected) throw new Error('Expected the dedicated project’s postgres bootstrap login');
    if (identity.marked) {
      await checkMarker(client, target);
    } else {
      const { rows: [state] } = await client.query(`
        SELECT EXISTS (SELECT FROM auth.users) AS auth_users,
               EXISTS (SELECT FROM pg_roles WHERE rolname IN ('${migrationRole}', '${runtimeRole}')) AS app_roles,
               EXISTS (SELECT FROM pg_namespace WHERE nspname IN ('drizzle', 'flow_staging_guard')) AS app_schemas,
               EXISTS (
                 SELECT FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
                   AND NOT EXISTS (SELECT FROM pg_depend d WHERE d.classid = 'pg_class'::regclass
                     AND d.objid = c.oid AND d.deptype = 'e')
               ) AS app_objects
      `);
      if (Object.values(state).some(Boolean)) {
        throw new Error('First setup requires an empty Supabase project with no application roles, objects or Auth users');
      }
      await client.query('CREATE SCHEMA flow_staging_guard');
      await client.query('REVOKE ALL ON SCHEMA flow_staging_guard FROM PUBLIC');
      await client.query(`CREATE TABLE ${marker} (organization_id text NOT NULL, project_ref text PRIMARY KEY)`);
      await client.query(`INSERT INTO ${marker} VALUES ($1, $2)`, [target.orgId, target.ref]);
    }
    await client.query('COMMIT');
    return !identity.marked;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

async function authRequest(target, key, path, body, token) {
  const response = await fetch(`${target.authOrigin}/auth/v1/${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { apikey: key, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`Supabase Auth returned HTTP ${response.status} for ${path.split('?')[0]}`);
  return response.status === 204 ? undefined : response.json();
}

async function checkAuthBaseline(env, target) {
  const key = requiredSetting(env, 'FLOW_STAGING_SUPABASE_PUBLISHABLE_KEY');
  if (!key.startsWith('sb_publishable_')) throw new Error('Use a staging Supabase publishable key');
  const settings = await authRequest(target, key, 'settings');
  if (settings.disable_signup !== true || settings.mailer_autoconfirm !== false || settings.external?.email !== true ||
      settings.external.anonymous_users !== false ||
      Object.entries(settings.external).some(([provider, enabled]) => provider !== 'email' && enabled === true) ||
      settings.saml_enabled === true) {
    throw new Error('Set staging Auth to email/password with confirmation required and signup and other providers disabled');
  }
  const { keys } = await authRequest(target, key, '.well-known/jwks.json');
  if (!Array.isArray(keys) || !keys.some(({ alg }) => alg === 'ES256' || alg === 'RS256')) {
    throw new Error('Staging Auth needs an ES256 or RS256 JWT signing key');
  }
}

async function syntheticAuthUsers(env, target) {
  const key = requiredSetting(env, 'FLOW_STAGING_SUPABASE_SECRET_KEY');
  if (!key.startsWith('sb_secret_')) throw new Error('Use a staging Supabase secret key for Auth admin operations');
  const passwords = fixtureRoles.map((role) => fixturePassword(env, role));
  if (new Set(passwords).size !== fixtureRoles.length) throw new Error('Use distinct synthetic fixture passwords');
  const { users } = await authRequest(target, key, 'admin/users?page=1&per_page=50');
  if (!Array.isArray(users) || users.length >= 50) throw new Error('Unexpected number of identities in the dedicated staging project');

  const fixtures = {};
  for (const [index, role] of fixtureRoles.entries()) {
    const email = fixtureEmail(role);
    const existing = users.find((user) => user.email?.toLowerCase() === email);
    const user = existing ?? await authRequest(target, key, 'admin/users', {
      email,
      password: passwords[index],
      email_confirm: true,
      app_metadata: { flow_fixture: fixtureTag, flow_fixture_role: role },
    });
    if (user.email !== email || !user.email_confirmed_at || user.app_metadata?.flow_fixture !== fixtureTag ||
        user.app_metadata?.flow_fixture_role !== role) {
      throw new Error(`The ${role} Auth account is not a confirmed Flow in Motion staging fixture`);
    }
    const publishableKey = env.FLOW_STAGING_SUPABASE_PUBLISHABLE_KEY;
    const session = await authRequest(target, publishableKey, 'token?grant_type=password', {
      email, password: passwords[index],
    });
    if (!session.access_token || session.user?.id !== user.id) throw new Error(`Unexpected ${role} fixture sign-in`);
    await authRequest(target, publishableKey, 'logout?scope=local', {}, session.access_token);
    fixtures[role] = { id: user.id, email };
  }
  return fixtures;
}

function verifyCatalog(settings, empty = false) {
  const migrationEnv = Object.fromEntries(Object.entries(settings).filter(([name]) =>
    name === 'POSTGRES_DB' || name.startsWith('POSTGRES_MIGRATION_')));
  const result = spawnSync(process.execPath, [verifyScript, ...(empty ? ['--empty'] : [])], {
    env: migrationEnv,
    stdio: 'inherit',
  });
  if (result.error || result.status !== 0) throw new Error('Staging migration and security catalog verification failed');
}

async function verifyRuntime(settings, target) {
  await usingClient(settings, 'runtime', async (client) => {
    await client.query('BEGIN READ ONLY');
    try {
      await checkMarker(client, target);
      const { rows: [identity] } = await client.query('SELECT current_user AS role');
      if (identity.role !== runtimeRole) throw new Error('The transaction pooler must use the restricted runtime login');
      await client.query(`SELECT set_config('app.current_user_id', 'staging-connection-check', true)`);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    const { rows: [context] } = await client.query(`SELECT NULLIF(current_setting('app.current_user_id', true), '') AS user_id`);
    if (context.user_id !== null) throw new Error('Runtime request context persisted across transactions');
  });
  console.log('Verified the restricted runtime login and transaction context through the TLS pooler.');
}

async function setup(settings, target, history) {
  await usingClient(settings, 'bootstrap', (client) => withStagingLock(client, async () => {
    const fresh = await initializeMarker(client, target);
    await bootstrapRoles(client, {
      migration: settings.POSTGRES_MIGRATION_PASSWORD,
      runtime: settings.POSTGRES_RUNTIME_PASSWORD,
    });
    await client.query(`GRANT USAGE ON SCHEMA flow_staging_guard TO ${migrationRole}, ${runtimeRole}`);
    await client.query(`GRANT SELECT ON ${marker} TO ${migrationRole}, ${runtimeRole}`);
    await usingClient(settings, 'migration', async (migration) => {
      await checkMarker(migration, target);
      await runMigrations(migration, history, 'plan');
      await runMigrations(migration, history, 'apply');
      verifyCatalog(settings, fresh);
    });
    await verifyRuntime(settings, target);
  }));
}

async function main([command, file, ...rest]) {
  if (rest.length || !['setup', 'verify', 'reset'].includes(command)) {
    throw new Error('Use database.mjs setup|verify|reset <path-to-.env.staging.local>');
  }
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('TLS certificate verification must be enabled');
  const env = loadStagingEnv(file);
  const target = approvedStagingTarget(env);
  const settings = databaseSettings(env, target, command);
  const history = await readMigrationHistory();
  await checkAuthBaseline(env, target);
  if (command === 'setup') {
    await setup(settings, target, history);
    return;
  }
  await usingClient(settings, 'migration', (client) => withStagingLock(client, async () => {
    await checkMarker(client, target);
    if (await runMigrations(client, history, 'plan')) throw new Error('Run staging setup before verifying or resetting fixtures');
    verifyCatalog(settings);
    await verifyRuntime(settings, target);
    if (command === 'reset') {
      const authUsers = await syntheticAuthUsers(env, target);
      const { tenantId, projectId, taskId } = await resetStagingFixtures({ client, authUsers });
      console.log(`Rebuilt the synthetic workspace ${tenantId}, project ${projectId}, and task ${taskId}.`);
    }
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error.code ? `Staging database operation failed (${error.code}).` : error.message);
    process.exitCode = 1;
  }
}
