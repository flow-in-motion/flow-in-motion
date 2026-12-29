import { setTimeout as delay } from 'node:timers/promises';

export function required(env, name) {
  const value = env[name];
  if (!value || value.trim() !== value) throw new Error(`Provide ${name}`);
  return value;
}

export function readStagingProject(env = process.env) {
  if (env.FLOW_QA_SYNTHETIC_ONLY !== '1') {
    throw new Error('Set FLOW_QA_SYNTHETIC_ONLY=1 for the approved isolated staging deployment.');
  }
  const ref = required(env, 'FLOW_QA_STAGE_REF');
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error('Invalid FLOW_QA_STAGE_REF');
  if (ref === 'xetrfbjblunoygvenubw') throw new Error('Production Supabase is outside the QA scope');
  const auth = required(env, 'FLOW_QA_AUTH_ORIGIN');
  if (auth !== `https://${ref}.supabase.co`) {
    throw new Error('FLOW_QA_AUTH_ORIGIN must match the staging project reference');
  }
  return { auth, ref };
}

export function readTarget(env = process.env) {
  const { auth, ref } = readStagingProject(env);
  const app = required(env, 'FLOW_QA_APP_ORIGIN');
  if (!/^https:\/\/(?:[a-z0-9-]+-)?staging(?:-[a-z0-9-]+)?\.onrender\.com$/.test(app)) {
    throw new Error('FLOW_QA_APP_ORIGIN must be the staging-named Render HTTPS origin');
  }
  if (env.FLOW_QA_API_ORIGIN && env.FLOW_QA_API_ORIGIN !== app) {
    throw new Error('Staging app and API must share the Render origin');
  }
  return { app, api: app, auth, ref };
}

export async function request(origin, path, { timeout = 8_000, ...options } = {}) {
  return fetchStaging(origin, path, timeout, options, 'error');
}

async function fetchStaging(origin, path, timeout, options, redirect) {
  const url = new URL(path, origin);
  if (url.origin !== origin) throw new Error('Request would leave the staging origin');
  try {
    return await fetch(url, {
      ...options,
      redirect,
      signal: AbortSignal.timeout(timeout),
    });
  } catch (error) {
    // Fetch errors can contain signed URLs. Only report the type.
    const reason = error instanceof Error && error.name === 'TimeoutError'
      ? 'timed out' : 'failed';
    throw new Error(`Staging request ${reason}`);
  }
}

export async function openStaging(target, env = process.env, report = () => {}) {
  const { app, auth } = target;
  const password = required(env, 'FLOW_QA_ACCESS_PASSWORD');
  const commit = required(env, 'FLOW_QA_COMMIT');
  const key = required(env, 'FLOW_QA_AUTH_PUBLISHABLE_KEY');
  if (password.length < 32 || password.length > 256 || !/^[a-f0-9]{40}$/.test(commit) ||
      !key.startsWith('sb_publishable_')) {
    throw new Error('Provide the approved staging gate credential, full commit SHA and staging publishable key');
  }
  const start = performance.now();
  let locked = false;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    if (attempt) await delay(4_000);
    let response;
    try {
      response = await request(app, '/', { timeout: 15_000, headers: { Accept: 'text/html' } });
    } catch {
      continue; // A sleeping free service may time out while Render starts it.
    }
    if (response.status === 401) {
      const html = await response.text();
      locked = html.includes('action="/_staging/access"') &&
        /\bnoindex\b/i.test(response.headers.get('x-robots-tag') ?? '');
      if (!locked) throw new Error('The staging access form or indexing restriction is missing');
      break;
    }
    await response.body?.cancel();
    if (response.status < 500) throw new Error('The staging home page is not behind the access gate');
  }
  if (!locked) throw new Error('Staging access gate did not wake within five probes');
  report(`Staging gate reachable after ${Math.round(performance.now() - start)} ms`);

  for (const path of ['/_staging/config.js', '/_staging/version', '/health/live', '/health/ready', '/api/v1/me']) {
    const denied = await request(app, path);
    await denied.body?.cancel();
    if (denied.status !== 401) throw new Error(`Staging access gate did not protect ${path}`);
  }
  const response = await fetchStaging(app, '/_staging/access', 8_000, {
    method: 'POST',
    headers: { Origin: app },
    body: new URLSearchParams({ password }),
  }, 'manual');
  const location = response.headers.get('location');
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith('__Host-staging='));
  await response.body?.cancel();
  if (response.status !== 303 || location !== '/' || !cookie ||
      !/;\s*HttpOnly(?:;|$)/i.test(cookie) || !/;\s*Secure(?:;|$)/i.test(cookie) ||
      !/;\s*SameSite=Strict(?:;|$)/i.test(cookie) || !/;\s*Path=\/(?:;|$)/i.test(cookie) ||
      /;\s*Domain=/i.test(cookie)) {
    throw new Error('Staging access did not issue the expected secure gate cookie');
  }
  const stagingRequest = (path, opts = {}) => request(app, path, {
    ...opts, headers: { ...opts.headers, Cookie: cookie.split(';', 1)[0] },
  });
  const version = await stagingRequest('/_staging/version');
  if (!version.ok || (await version.json()).commit !== commit) {
    throw new Error('Deployed staging commit differs from FLOW_QA_COMMIT');
  }
  const config = await stagingRequest('/_staging/config.js');
  const runtime = /^window\.stagingAuth=(\{.+\});$/.exec((await config.text()).trim());
  if (!config.ok || !runtime) throw new Error('Missing staging Auth configuration');
  let parsed;
  try {
    parsed = JSON.parse(runtime[1]);
  } catch {
    throw new Error('Invalid staging Auth configuration');
  }
  if (parsed.url !== auth || parsed.publishableKey !== key) {
    throw new Error('Deployed staging Auth configuration differs from the approved target');
  }
  report('Gate, deployed Git commit and staging Auth binding verified');
  return stagingRequest;
}

export async function checkAvailability(stagingRequest, report = () => {}) {
  const live = await stagingRequest('/health/live');
  if (!live.ok || (await live.json()).status !== 'ok') throw new Error('Staging liveness failed');

  const warm = [];
  for (let sample = 0; sample < 3; sample += 1) {
    const before = performance.now();
    const response = await stagingRequest('/health/ready', { timeout: 5_000 });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Readiness returned HTTP ${response.status}`);
    }
    const status = await response.json();
    if (status.status !== 'ok' || status.info?.postgres?.status !== 'up') {
      throw new Error('Readiness did not report PostgreSQL up');
    }
    const elapsed = Math.round(performance.now() - before);
    if (elapsed > 5_000) throw new Error('Warm readiness exceeded 5000 ms');
    warm.push(elapsed);
  }
  report(`Warm readiness in ms, three serial samples: ${warm.join(', ')}`);
}
