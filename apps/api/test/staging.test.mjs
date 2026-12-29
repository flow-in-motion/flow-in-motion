// After build:staging, run with node --test apps/api/test/staging.test.mjs.
// Only the local listener is contacted. No database or hosted Auth is needed.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { checkAuthSettings, stagingConfig } from '../dist/staging/config.js';
import { installStagingSite } from '../dist/staging/site.js';

const ref = 'a'.repeat(20);
const env = {
  NODE_ENV: 'production',
  LOG_LEVEL: 'silent',
  APP_URL: 'https://flow-staging.onrender.com',
  STAGING_ACCESS_PASSWORD: randomBytes(32).toString('hex'),
  STAGING_PROJECT_REF: ref,
  SUPABASE_URL: `https://${ref}.supabase.co`,
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_fixture',
  SUPABASE_SECRET_KEY: 'sb_secret_fixture',
  POSTGRES_HOST: 'fixture.pooler.supabase.com',
  POSTGRES_PORT: '6543',
  POSTGRES_DB: 'postgres',
  POSTGRES_RUNTIME_USER: `research_tracker_app.${ref}`,
  POSTGRES_RUNTIME_PASSWORD: 'fixture',
  POSTGRES_VERIFY_SUPABASE_PROJECT: 'true',
  POSTGRES_SSL_MODE: 'verify-full',
  POSTGRES_SSL_CA: 'fixture',
  RENDER_GIT_COMMIT: 'b'.repeat(40),
};

test('staging rejects unsafe configuration before network access', () => {
  const production = 'xetrfbjblunoygvenubw';
  for (const overrides of [
    {
      STAGING_PROJECT_REF: production,
      SUPABASE_URL: `https://${production}.supabase.co`,
      POSTGRES_RUNTIME_USER: `research_tracker_app.${production}`,
    },
    { STAGING_ACCESS_PASSWORD: '' },
    { APP_URL: 'http://example.org' },
    { SUPABASE_PUBLISHABLE_KEY: env.SUPABASE_SECRET_KEY },
    { SUPABASE_URL: 'https://other.supabase.co' },
    { POSTGRES_RUNTIME_USER: `postgres.${ref}` },
    { POSTGRES_SSL_MODE: 'require' },
    { POSTGRES_VERIFY_SUPABASE_PROJECT: 'false' },
    { NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { POSTGRES_MIGRATION_PASSWORD: 'fixture' },
    { FEEDBACK_EMAIL_TO: 'fixture@example.org' },
    { NODE_ENV: 'development' },
  ])
    assert.throws(() => stagingConfig({ ...env, ...overrides }));
  assert.equal(
    stagingConfig({ ...env, APP_URL: 'http://127.0.0.1:3000' }).host,
    '127.0.0.1',
  );
});

test('staging requires a closed Auth project', async (t) => {
  const config = stagingConfig(env);
  let body = {};
  t.mock.method(globalThis, 'fetch', (url, { headers }) => {
    assert.equal(url, env.SUPABASE_URL + '/auth/v1/settings');
    assert.equal(headers.apikey, env.SUPABASE_PUBLISHABLE_KEY);
    return Response.json(body);
  });
  await assert.rejects(checkAuthSettings(config.auth));
  body = {
    disable_signup: false,
    external: { anonymous_users: false, email: true },
  };
  await assert.rejects(checkAuthSettings(config.auth));
  body.disable_signup = true;
  await checkAuthSettings(config.auth);
  body.external.anonymous_users = true;
  await assert.rejects(checkAuthSettings(config.auth));
});

test('compiled site, assets, health, metadata and API share the gate', async (t) => {
  assert.ok(
    !existsSync(new URL('../../../.env', import.meta.url)),
    'Use a clean staging checkout',
  );
  const originalEnvironment = process.env;
  process.env = { ...env };
  t.after(() => {
    process.env = originalEnvironment;
  });
  const config = stagingConfig(env);
  const { createApp } = await import('../dist/create-app.js');
  const app = await createApp((app) => installStagingSite(app, config));
  t.after(() => app.close());
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const request = (path, options) =>
    fetch(origin + path, { redirect: 'manual', ...options });
  const unlock = (password, origin = config.origin) =>
    request('/_staging/access', {
      method: 'POST',
      headers: { origin },
      body: new URLSearchParams({ password }),
    });
  for (const path of [
    '/',
    '/projects',
    '/_staging/config.js',
    '/_staging/version',
    '/health/live',
    '/health/ready',
    '/favicon.ico',
    '/api/v1/me',
    '/api/docs',
  ]) {
    const result = await request(path);
    assert.equal(result.status, 401, path);
    assert.match(result.headers.get('cache-control'), /no-store/);
  }
  assert.equal(
    (await request('/api/v1/me', { method: 'OPTIONS' })).status,
    401,
  );
  assert.equal((await unlock('incorrect')).status, 401);
  assert.equal(
    (await unlock(config.password, 'https://other.example')).status,
    403,
  );
  const access = await unlock(config.password);
  assert.equal(access.status, 303);
  const cookie = access.headers.get('set-cookie');
  assert.ok(
    /^__Host-staging=.*HttpOnly; Secure; SameSite=Strict$/.test(cookie),
  );
  const get = (path) =>
    request(path, { headers: { cookie: cookie.split(';')[0] } });
  assert.equal((await get('/health/live')).status, 200);
  assert.equal((await get('/api/v1/me')).status, 401);
  assert.equal((await get('/api/docs')).status, 404);
  assert.equal((await get('/API/docs')).status, 404);
  assert.equal(
    (
      await request('/_staging/access/', {
        method: 'POST',
        headers: { cookie: cookie.split(';')[0] },
        body: new URLSearchParams({ password: config.password }),
      })
    ).status,
    404,
  );
  assert.equal((await get('/_staging/missing')).status, 404);
  assert.equal((await get('/assets/missing.js')).status, 404);
  assert.equal((await get('/health/missing')).status, 404);
  assert.deepEqual(await (await get('/_staging/version')).json(), {
    commit: env.RENDER_GIT_COMMIT,
  });
  const runtime = await (await get('/_staging/config.js')).text();
  assert.equal(runtime, `window.stagingAuth=${JSON.stringify(config.auth)};`);
  const page = await get('/projects');
  assert.equal(page.status, 200);
  assert.ok(
    page.headers.get('content-security-policy').includes(config.auth.url),
  );
  const html = await page.text();
  assert.equal(html, await (await get('/')).text());
  assert.doesNotMatch(html, /flowinmotion\.org|execute-api/);
  const asset = html.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  assert.equal((await request(asset)).status, 401);
  const script = await get(asset);
  assert.equal(script.status, 200);
  assert.match(script.headers.get('cache-control'), /no-store/);
  assert.doesNotMatch(
    await script.text(),
    /localhost:3000|flowinmotion\.org|execute-api/,
  );
  const later = Date.now() + 8 * 60 * 60 * 1000;
  t.mock.method(Date, 'now', () => later);
  assert.equal((await get('/health/live')).status, 401);
  for (let i = 0; i < 20; i++) {
    assert.equal((await unlock('incorrect')).status, 401);
  }
  assert.equal((await unlock(config.password)).status, 429);
});
