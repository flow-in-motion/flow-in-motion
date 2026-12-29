import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runHostedApp } from './hosted-app.mjs';
import { checkAvailability, openStaging, readTarget, request } from './hosted-target.mjs';

const staging = {
  FLOW_QA_SYNTHETIC_ONLY: '1',
  FLOW_QA_STAGE_REF: 'abcdefghijklmnopqrst',
  FLOW_QA_AUTH_ORIGIN: 'https://abcdefghijklmnopqrst.supabase.co',
  FLOW_QA_APP_ORIGIN: 'https://flow-staging.onrender.com',
  FLOW_QA_API_ORIGIN: 'https://flow-staging.onrender.com',
};

test('hosted target requires an explicit synthetic staging configuration', () => {
  const target = readTarget(staging);
  assert.equal(target.ref, staging.FLOW_QA_STAGE_REF);
  for (const [name, value] of [
    ['FLOW_QA_SYNTHETIC_ONLY', ''],
    ['FLOW_QA_STAGE_REF', 'xetrfbjblunoygvenubw'],
    ['FLOW_QA_AUTH_ORIGIN', 'https://differentproject0000.supabase.co'],
    ['FLOW_QA_APP_ORIGIN', 'https://flow.onrender.com'],
    ['FLOW_QA_APP_ORIGIN', 'https://flow-staging.onrender.com.evil.example'],
    ['FLOW_QA_APP_ORIGIN', 'https://user@flow-staging.onrender.com'],
    ['FLOW_QA_API_ORIGIN', 'https://flow-staging.onrender.com/path'],
    ['FLOW_QA_API_ORIGIN', 'https://user@flow-staging.onrender.com'],
    ['FLOW_QA_API_ORIGIN', 'http://127.0.0.1:3000'],
  ]) {
    assert.throws(() => readTarget({ ...staging, [name]: value }), Error, name);
  }
});

test('hosted app fails before network access when keys are absent', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch');
  await assert.rejects(runHostedApp({ env: staging }), /Provide FLOW_QA_AUTH_SECRET_KEY/);
  assert.equal(fetch.mock.callCount(), 0);
});

test('a hosted request rejects cross-origin URLs and disables redirects', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response());
  const origin = staging.FLOW_QA_API_ORIGIN;
  await assert.rejects(request(origin, '//outside.example/token'), /leave the staging origin/);
  assert.equal(fetch.mock.callCount(), 0);
  await request(origin, '/health/live', { redirect: 'follow' });
  const [[url, opts]] = fetch.mock.calls.map(({ arguments: args }) => args);
  assert.equal(url.origin, origin);
  assert.equal(opts.redirect, 'error');
  assert.ok(opts.signal instanceof AbortSignal);
});

test('availability collects exactly three sequential warm database probes', async (t) => {
  let inFlight = false;
  const paths = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(inFlight, false);
    inFlight = true;
    await Promise.resolve();
    paths.push(url.pathname);
    inFlight = false;
    return Response.json({ status: 'ok', info: { postgres: { status: 'up' } } });
  });
  await checkAvailability((path, opts) => request(staging.FLOW_QA_APP_ORIGIN, path, opts));
  assert.deepEqual(paths, ['/health/live', '/health/ready', '/health/ready', '/health/ready']);
});

test('availability fails when a reachable API does not report a ready database', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ status: 'ok' }));
  await assert.rejects(
    checkAvailability((path, opts) => request(staging.FLOW_QA_APP_ORIGIN, path, opts)),
    /did not report PostgreSQL up/,
  );
});

test('staging gate cookie remains scoped to the approved commit and origin', async (t) => {
  const env = {
    ...staging,
    FLOW_QA_ACCESS_PASSWORD: 'synthetic-testing-value-only-32-chars',
    FLOW_QA_COMMIT: 'f'.repeat(40),
    FLOW_QA_AUTH_PUBLISHABLE_KEY: 'sb_publishable_test',
  };
  const target = readTarget(env);
  const fetch = t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (url.pathname === '/') {
      return new Response('<form action="/_staging/access"></form>',
        { status: 401, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === '/_staging/access') {
      assert.equal(opts.redirect, 'manual');
      assert.equal(opts.headers.Origin, target.app);
      return new Response(null, { status: 303, headers: {
        Location: '/',
        'Set-Cookie': '__Host-staging=synthetic; Path=/; HttpOnly; Secure; SameSite=Strict',
      } });
    }
    if (!opts.headers?.Cookie) return new Response(null, { status: 401 });
    assert.equal(opts.headers.Cookie, '__Host-staging=synthetic');
    if (url.pathname === '/_staging/version') return Response.json({ commit: env.FLOW_QA_COMMIT });
    return new Response(`window.stagingAuth=${JSON.stringify({
      url: target.auth, publishableKey: env.FLOW_QA_AUTH_PUBLISHABLE_KEY,
    })};`);
  });
  const unlocked = await openStaging(target, env);
  const callsBefore = fetch.mock.callCount();
  await assert.rejects(unlocked('https://outside.example/'), /leave the staging origin/);
  assert.equal(fetch.mock.callCount(), callsBefore);
  await assert.rejects(openStaging(target, { ...env, FLOW_QA_COMMIT: 'a'.repeat(40) }), /differs/);
});
