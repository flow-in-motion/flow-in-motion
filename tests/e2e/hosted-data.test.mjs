import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  connectionOptions,
  migrationRole,
  runtimeRole,
} from '../../database/migrations/scripts/database-connection.mjs';
import { readMigrationHistory } from '../../database/migrations/scripts/migration-history.mjs';
import { openStaging, readStagingProject, readTarget, request, required } from './hosted-target.mjs';

const run = promisify(execFile);
const migrationsPackage = new URL('../../database/migrations/package.json', import.meta.url);
const verifier = fileURLToPath(new URL('./scripts/verify-database.mjs', migrationsPackage));
const dbMode = process.env.FLOW_QA_DB_MODE;
const authMode = process.env.FLOW_QA_AUTH_LINKS;

function databaseEnv(ref) {
  const host = required(process.env, 'FLOW_QA_DB_POOLER_HOST');
  assert(/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host), 'Use the approved staging Supabase pooler host');
  const ca = process.env.FLOW_QA_DB_SSL_CA?.trim();
  assert(ca, 'Provide FLOW_QA_DB_SSL_CA');
  return {
    POSTGRES_DB: 'postgres',
    POSTGRES_MIGRATION_HOST: host,
    POSTGRES_MIGRATION_PORT: '5432',
    POSTGRES_MIGRATION_USER: `${migrationRole}.${ref}`,
    POSTGRES_MIGRATION_PASSWORD: required(process.env, 'FLOW_QA_DB_MIGRATION_PASSWORD'),
    POSTGRES_MIGRATION_SSL_MODE: 'verify-full',
    POSTGRES_MIGRATION_SSL_CA: ca,
    POSTGRES_HOST: host,
    POSTGRES_PORT: '6543',
    POSTGRES_RUNTIME_USER: `${runtimeRole}.${ref}`,
    POSTGRES_RUNTIME_PASSWORD: required(process.env, 'FLOW_QA_DB_RUNTIME_PASSWORD'),
    POSTGRES_SSL_MODE: 'verify-full',
    POSTGRES_SSL_CA: ca,
  };
}

test('hosted migration ledger, catalog, and runtime pooler', {
  skip: dbMode ? false : 'Set FLOW_QA_DB_MODE=empty or populated after the staging migration handoff',
  timeout: 70_000,
}, async (t) => {
  const { ref } = readStagingProject();
  assert(['empty', 'populated'].includes(dbMode), 'FLOW_QA_DB_MODE must be empty or populated');
  const env = databaseEnv(ref);
  const history = await readMigrationHistory();
  const args = [verifier];
  if (dbMode === 'empty') args.push('--empty');
  try {
    const { stdout } = await run(process.execPath, args, {
      env: {
        ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        POSTGRES_DB: env.POSTGRES_DB,
        ...Object.fromEntries(Object.entries(env).filter(([key]) => key.startsWith('POSTGRES_MIGRATION_'))),
      },
      timeout: 45_000,
      windowsHide: true,
    });
    assert(stdout.startsWith(`Verified ${history.length} migrations, `));
  } catch {
    throw new Error(`The read-only database verifier could not confirm ${dbMode} staging parity through ${history.at(-1).tag}`);
  }
  t.diagnostic(`Verified ${dbMode} staging ledger and catalog through ${history.at(-1).tag} (${history.length} migrations)`);

  const { Client } = createRequire(migrationsPackage)('pg');
  const client = new Client({ ...connectionOptions(env, 'runtime'), query_timeout: 8_000 });
  try {
    await client.connect();
    const { rows: [state] } = await client.query(`
      SELECT current_user AS role,
             current_setting('server_version_num')::integer / 10000 AS major,
             count(*) = 0 AS anonymous_rows
        FROM (SELECT 1 FROM public.projects LIMIT 1) AS visible
    `);
    assert(client.connection.stream.authorized && state.role === runtimeRole &&
      state.major === 17 && state.anonymous_rows);
  } catch {
    throw new Error('Staging runtime pooler did not confirm verified TLS, PostgreSQL 17, and context-free RLS');
  } finally {
    await client.end();
  }
  t.diagnostic('Verified PostgreSQL 17 and context-free RLS through the TLS runtime pooler');
});

function authClient(target, key) {
  const { createClient } = createRequire(new URL('../../apps/web/package.json', import.meta.url))('@supabase/supabase-js');
  return createClient(target.auth, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: (input, options) => {
        const url = new URL(input);
        const endpoint = `${options?.method} ${url.pathname}`;
        const allowed = ['POST /auth/v1/admin/generate_link', 'POST /auth/v1/verify',
          'POST /auth/v1/token'].includes(endpoint) ||
          /^(?:GET|DELETE) \/auth\/v1\/admin\/users\/[0-9a-f-]{36}$/.test(endpoint);
        assert(allowed && url.origin === target.auth, 'Unexpected endpoint in the no-send Auth drill');
        return request(target.auth, url.href, options);
      },
    },
  }).auth;
}

async function verifyOnce(auth, type, redirect, properties, userId) {
  assert(properties?.verification_type === type &&
    typeof properties.hashed_token === 'string' && properties.hashed_token.length > 0 &&
    properties.redirect_to === redirect.href, `${type} link had an unexpected token type or redirect`);
  const input = { token_hash: properties.hashed_token, type };
  const confirmed = await auth.verifyOtp(input);
  assert(!confirmed.error && confirmed.data.session?.user.id === userId, `${type} token verification failed`);
  const repeated = await auth.verifyOtp(input);
  assert(repeated.error?.code === 'otp_expired' && !repeated.data.session, `${type} token replay was not rejected`);
}

test('hosted signup and recovery link handling without outbound email', {
  skip: authMode ? false : 'Set FLOW_QA_AUTH_LINKS=1 to enable the staging no-send Auth drill',
  timeout: 270_000,
}, async (t) => {
  const target = readTarget();
  assert(authMode === '1', 'FLOW_QA_AUTH_LINKS must be 1');
  const secret = required(process.env, 'FLOW_QA_AUTH_SECRET_KEY');
  const publishable = required(process.env, 'FLOW_QA_AUTH_PUBLISHABLE_KEY');
  assert(secret.startsWith('sb_secret_') && publishable.startsWith('sb_publishable_'), 'Use staging Auth keys');
  const { admin } = authClient(target, secret);
  const auth = authClient(target, publishable);
  const email = `flow-qa-${randomUUID()}@example.invalid`;
  const password = `Qa!3-${randomUUID()}`;
  const confirm = new URL('/auth/confirm', target.app);
  confirm.searchParams.set('returnTo', '/projects');
  const callback = new URL('/auth/callback', target.app);
  const stagingRequest = await openStaging(target);
  for (const route of [confirm, callback]) {
    const response = await stagingRequest(route.pathname + route.search);
    const html = await response.text();
    assert(response.ok && html.includes('id="root"'), `The staging app shell is missing at ${route.pathname}`);
  }

  let userId;
  try {
    const signup = { type: 'signup', email, password, options: { redirectTo: confirm.href } };
    const generated = await admin.generateLink(signup);
    if (generated.data.user?.email === email && /^[0-9a-f-]{36}$/.test(generated.data.user.id)) {
      userId = generated.data.user.id;
    }
    assert(!generated.error && userId, `Signup link generation failed; check the synthetic identity ${email}`);
    await verifyOnce(auth, signup.type, confirm, generated.data.properties, userId);
    const login = await authClient(target, publishable).signInWithPassword({ email, password });
    assert(!login.error && login.data.session?.user.id === userId, 'Sign-in after signup confirmation failed');

    const recovery = { type: 'recovery', email, options: { redirectTo: callback.href } };
    const recovered = await admin.generateLink(recovery);
    assert(!recovered.error && recovered.data.user?.id === userId, 'Recovery link generation failed');
    await verifyOnce(auth, recovery.type, callback, recovered.data.properties, userId);
    t.diagnostic('Signup and recovery tokens were single-use and sign-in after signup confirmation succeeded');
  } finally {
    if (userId) {
      try {
        await admin.deleteUser(userId);
      } finally {
        const after = await admin.getUserById(userId);
        assert(after.error?.code === 'user_not_found', `Auth fixture cleanup was not confirmed for ${email}`);
      }
      t.diagnostic('Synthetic Auth identity deletion confirmed');
    }
  }
});

test('hosted Auth email template delivery, inbox receipt, and password reset', {
  skip: 'Outbound email is outside the approved staging release',
}, () => {});
