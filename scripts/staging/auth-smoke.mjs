import { randomBytes, randomUUID } from 'node:crypto';
import { stdin, stderr } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';
import {
  STAGING_FIXTURE_PROJECT_ID,
  STAGING_FIXTURE_PROJECT_TITLE,
  STAGING_FIXTURE_SLUG,
  STAGING_FIXTURE_TASK_ID,
  STAGING_FIXTURE_TENANT_ID,
} from './fixtures.mjs';
import {
  approvedStagingTarget,
  fixtureEmail,
  fixturePassword,
  fixtureRoles,
  fixtureTag,
  loadStagingEnv,
  requiredSetting,
} from './target.mjs';

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SIGNUP_PATH = '/auth/confirm';
const RECOVERY_PATH = '/auth/callback';
const RETURN_TO = '/?stagingAuthSmoke=1';
const EMAIL_INTERVAL_MS = 61_000;

class SmokeError extends Error {}

function check(condition, message) {
  if (!condition) throw new SmokeError(message);
}

function setting(env, name, pattern) {
  try {
    const value = requiredSetting(env, name);
    if (!pattern || pattern.test(value)) return value;
  } catch {
    // The value may be a credential. Report only the configuration name.
  }
  throw new SmokeError(`Set ${name} for the approved staging target.`);
}

function originSetting(env, name, hostedSuffixes) {
  const value = setting(env, name);
  const url = URL.parse(value);
  check(
    url && (value === url.origin || value === `${url.origin}/`),
    `${name} must be an exact staging origin.`,
  );
  const hostname = url.hostname;
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  const isHostedStaging =
    url.protocol === 'https:' &&
    !url.port &&
    hostedSuffixes.some((suffix) => {
      const label = hostname.slice(0, -suffix.length);
      return hostname.endsWith(suffix) && /^[a-z0-9-]+$/.test(label) && /(?:^|-)staging(?:-|$)/.test(label);
    });
  check(
    ((url.protocol === 'http:' || url.protocol === 'https:') && isLoopback) ||
      isHostedStaging,
    `${name} must be an HTTPS staging origin on ${hostedSuffixes.map((suffix) => suffix.slice(1)).join(' or ')}, or loopback.`,
  );
  return url.origin;
}

async function request(
  label,
  url,
  { method = 'GET', headers = {}, body, status = [200] } = {},
) {
  const form = body instanceof URLSearchParams;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        ...headers,
        ...(body !== undefined && {
          'Content-Type': form
            ? 'application/x-www-form-urlencoded'
            : 'application/json',
        }),
      },
      body: form || body === undefined ? body : JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new SmokeError(`${label} failed to connect or timed out.`);
  }
  if (!status.includes(response.status)) {
    await response.body?.cancel().catch(() => undefined);
    throw new SmokeError(
      `${label} returned HTTP ${response.status}. Expected ${status.join(' or ')}.`,
    );
  }
  return response;
}

async function stagingGate(env, origin) {
  if (env.FLOW_STAGING_ACCESS_PASSWORD === undefined && !new URL(origin).hostname.endsWith('.onrender.com')) return {};
  const password = setting(env, 'FLOW_STAGING_ACCESS_PASSWORD', /^.{32,256}$/);
  const preflight = await request(
    'Staging gate anonymous denial',
    `${origin}/_staging/version`,
    { status: [401] },
  );
  await preflight.body?.cancel().catch(() => undefined);
  const response = await request(
    'Staging gate sign-in',
    `${origin}/_staging/access`,
    {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({ password }),
      status: [303],
    },
  );
  const name = origin.startsWith('https:') ? '__Host-staging' : 'staging-local';
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .find((value) => value.startsWith(`${name}=`));
  await response.body?.cancel().catch(() => undefined);
  check(
    response.headers.get('location') === '/' &&
      cookie &&
      /^[\w-]{43}$/.test(cookie.slice(name.length + 1)),
    'The staging gate did not issue the expected origin-scoped session.',
  );
  report(
    'Staging gate denied anonymous access and accepted the staging passphrase',
  );
  return { Cookie: cookie };
}

async function verifyGatedAuthTarget(env, origin, headers) {
  if (!headers.Cookie) return;
  const response = await request('Staging frontend Auth binding', `${origin}/_staging/config.js`, { headers });
  const config = /^window\.stagingAuth=(\{[^\r\n]*\});\s*$/.exec(await response.text());
  let published;
  try {
    published = JSON.parse(config?.[1] ?? 'null');
  } catch {
    throw new SmokeError('The gated staging frontend returned an invalid Auth configuration.');
  }
  check(
    published?.url === approvedStagingTarget(env).authOrigin &&
      published.publishableKey === env.FLOW_STAGING_SUPABASE_PUBLISHABLE_KEY,
    'The gated staging frontend is bound to a different Supabase Auth project or key.',
  );
}

async function responseJson(response, label) {
  try {
    return await response.json();
  } catch {
    throw new SmokeError(`${label} returned invalid JSON.`);
  }
}

function authClient(issuer, apiKey) {
  return (label, path, options = {}) => {
    const { token, ...requestOptions } = options;
    return request(label, `${issuer}${path}`, {
      ...requestOptions,
      headers: {
        apikey: apiKey,
        'X-Supabase-Api-Version': '2024-01-01',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    });
  };
}

function report(label) {
  console.log(`PASS ${label}`);
}

function verifiedSession(data, email, label) {
  check(
    UUID.test(data?.user?.id ?? '') &&
      data?.user?.email?.toLowerCase() === email &&
      typeof data?.access_token === 'string' &&
      data.access_token.length > 0,
    `${label} returned an unexpected identity or session.`,
  );
  return {
    id: data.user.id,
    token: data.access_token,
    appMetadata: data.user.app_metadata,
  };
}

async function signIn(auth, email, password, label) {
  const response = await auth(label, '/token?grant_type=password', {
    method: 'POST',
    body: { email, password },
  });
  return verifiedSession(await responseJson(response, label), email, label);
}

async function smokeApi(env, auth) {
  const apiOrigin = originSetting(env, 'FLOW_STAGING_API_URL', [
    '.onrender.com',
  ]);
  const tenantId = STAGING_FIXTURE_TENANT_ID;
  const projectId = STAGING_FIXTURE_PROJECT_ID;
  const taskId = STAGING_FIXTURE_TASK_ID;
  let accounts;
  try {
    accounts = fixtureRoles.map((role) => ({
      role,
      email: fixtureEmail(role),
      password: fixturePassword(env, role),
    }));
  } catch (error) {
    throw new SmokeError(error.message);
  }

  const gateHeaders = await stagingGate(env, apiOrigin);
  await verifyGatedAuthTarget(env, apiOrigin, gateHeaders);
  async function app(label, path, status, token) {
    const response = await request(label, `${apiOrigin}${path}`, {
      headers: {
        ...gateHeaders,
        ...(token && { Authorization: `Bearer ${token}` }),
      },
      status: [status],
    });
    if (status === 200) return responseJson(response, label);
    await response.body?.cancel().catch(() => undefined);
  }

  const workspaceProjects = `/api/v1/tenant/${tenantId}/projects`;
  const ownProject = `/api/v1/me/projects/${projectId}`;
  const ownTask = `/api/v1/me/tasks/${taskId}`;
  await app('App readiness', '/health/ready', 200);
  await app('Anonymous profile denial', '/api/v1/me', 401);
  await app('Anonymous workspace denial', workspaceProjects, 401);
  await app('Anonymous project denial', ownProject, 401);
  await app('Anonymous private task denial', ownTask, 401);
  report('App ready and anonymous access denied');

  const sessions = {};
  try {
    const userIds = new Set();
    for (const { role, email, password } of accounts) {
      const session = await signIn(
        auth,
        email,
        password,
        `Supabase ${role} sign-in`,
      );
      sessions[role] = session.token;
      check(
        session.appMetadata?.flow_fixture === fixtureTag &&
          session.appMetadata?.flow_fixture_role === role,
        `Supabase did not return the expected tagged ${role} fixture.`,
      );
      check(
        !userIds.has(session.id),
        'Supabase returned duplicate fixture identities.',
      );
      userIds.add(session.id);
      const profile = await app(
        `App ${role} profile`,
        '/api/v1/me',
        200,
        session.token,
      );
      check(
        UUID.test(profile?.id ?? '') &&
          profile?.email?.toLowerCase() === email &&
          profile.status === 'active',
        `The app returned an unexpected ${role} profile.`,
      );
    }
    report('Three synthetic Supabase password sessions accepted by the app');

    const workspace = await app(
      'Owner current workspace',
      '/api/v1/workspaces/current',
      200,
      sessions.owner,
    );
    check(
      workspace?.id === tenantId &&
        workspace.slug === STAGING_FIXTURE_SLUG &&
        workspace.membershipRole === 'owner',
      'The owner did not reach the expected staging fixture workspace.',
    );
    const project = await app('Owner project', ownProject, 200, sessions.owner);
    check(
      project?.id === projectId &&
        project.tenantId === tenantId &&
        project.title === STAGING_FIXTURE_PROJECT_TITLE,
      'The owner did not reach the expected staging fixture project.',
    );
    const task = await app('Owner private task', ownTask, 200, sessions.owner);
    check(
      task?.id === taskId &&
        task.projectId === projectId &&
        task.visibility === 'Private',
      'The owner did not reach the expected private staging task.',
    );
    report(
      'Fixture owner can read the intended workspace, project and private task',
    );

    const memberWorkspaces = await app(
      'Limited member workspaces',
      '/api/v1/workspaces',
      200,
      sessions.member,
    );
    check(
      Array.isArray(memberWorkspaces?.data) &&
        memberWorkspaces.data.some(
          (item) =>
            item.id === tenantId && item.membershipRole === 'limited_member',
        ),
      'The limited member did not reach the expected staging fixture workspace.',
    );
    await app(
      'Limited-member project denial',
      ownProject,
      404,
      sessions.member,
    );
    await app(
      'Limited-member private task denial',
      ownTask,
      404,
      sessions.member,
    );
    await app(
      'Outsider workspace denial',
      workspaceProjects,
      403,
      sessions.outsider,
    );
    await app('Outsider project denial', ownProject, 404, sessions.outsider);
    await app('Outsider private task denial', ownTask, 404, sessions.outsider);
    report(
      'Limited member and outsider denied access to the owner project and private task',
    );
  } finally {
    const results = await Promise.allSettled(
      Object.values(sessions).map(async (token) => {
        const response = await auth(
          'Fixture session logout',
          '/logout?scope=local',
          {
            method: 'POST',
            token,
            status: [204],
          },
        );
        await response.body?.cancel().catch(() => undefined);
      }),
    );
    if (results.some((result) => result.status === 'rejected')) {
      console.error(
        'One or more fixture session logouts could not be confirmed.',
      );
      process.exitCode = 1;
    }
  }
}

async function readEmailLink(label, signal) {
  stderr.write(
    `Copy the ${label} link directly from the approved inbox. Paste it here and press Enter. Input is hidden.\n`,
  );
  const muted = new Writable({
    write(_chunk, _encoding, done) {
      done();
    },
  });
  const prompt = createInterface({
    input: stdin,
    output: muted,
    terminal: true,
    historySize: 0,
  });
  const cancellation = new AbortController();
  prompt.on('SIGINT', () => cancellation.abort());
  try {
    return (
      await prompt.question('', {
        signal: AbortSignal.any([
          signal,
          cancellation.signal,
          AbortSignal.timeout(300_000),
        ]),
      })
    ).trim();
  } catch {
    throw new SmokeError(`The ${label} link was not supplied.`);
  } finally {
    prompt.close();
    muted.end();
  }
}

async function verifyEmailLink(
  auth,
  origin,
  path,
  type,
  email,
  expectedId,
  acceptedAt,
  signal,
) {
  const link = URL.parse(await readEmailLink(type, signal));
  check(
    link &&
      link.origin === origin &&
      link.pathname === path &&
      !link.username &&
      !link.password &&
      !link.hash &&
      link.searchParams.getAll('type').length === 1 &&
      link.searchParams.get('type') === type &&
      link.searchParams.getAll('token_hash').length === 1,
    `The ${type} message did not contain the expected staging callback link.`,
  );
  const tokenHash = link.searchParams.get('token_hash');
  check(
    tokenHash &&
      (type !== 'signup' ||
        (link.searchParams.getAll('returnTo').length === 1 &&
          link.searchParams.get('returnTo') === RETURN_TO)),
    `The ${type} link is missing its token hash or expected return path.`,
  );
  report(
    `${type} link received and validated after ${Math.round((Date.now() - acceptedAt) / 1000)}s including operator input`,
  );

  const body = { token_hash: tokenHash, type };
  const label = `${type} verification`;
  const response = await auth(label, '/verify', { method: 'POST', body });
  const session = verifiedSession(
    await responseJson(response, label),
    email,
    label,
  );
  check(
    session.id === expectedId,
    `The ${type} link resolved to an unexpected Auth account.`,
  );

  const replay = await auth(`${type} replay`, '/verify', {
    method: 'POST',
    body,
    status: [400, 401, 403],
  });
  const replayError = await responseJson(replay, `${type} replay`);
  check(
    (replayError?.code ?? replayError?.error_code) === 'otp_expired',
    `The ${type} link replay did not fail as an expired token.`,
  );
  report(`${type} token verified once and replay rejected`);
  return session;
}

async function smokeEmail(env, auth, admin) {
  check(
    stdin.isTTY && stderr.isTTY,
    'The email drill requires an interactive terminal for hidden link entry.',
  );
  const appOrigin = originSetting(env, 'FLOW_STAGING_APP_URL', [
    '.pages.dev',
    '.onrender.com',
  ]);
  const email = setting(env, 'FLOW_STAGING_EMAIL_INBOX', EMAIL).toLowerCase();
  check(
    setting(env, 'FLOW_STAGING_EMAIL_APPROVAL', EMAIL).toLowerCase() === email,
    'FLOW_STAGING_EMAIL_APPROVAL must repeat the explicitly authorized inbox.',
  );

  if (
    env.FLOW_STAGING_ACCESS_PASSWORD !== undefined ||
    new URL(appOrigin).hostname.endsWith('.onrender.com')
  ) {
    check(
      appOrigin ===
        originSetting(env, 'FLOW_STAGING_API_URL', ['.onrender.com']),
      'The gated staging frontend and API must use the same approved origin.',
    );
  }
  const gateHeaders = await stagingGate(env, appOrigin);
  await verifyGatedAuthTarget(env, appOrigin, gateHeaders);
  for (const path of [SIGNUP_PATH, RECOVERY_PATH]) {
    const fallback = await request(
      `Frontend ${path} fallback`,
      `${appOrigin}${path}`,
      { headers: { ...gateHeaders, Accept: 'text/html' } },
    );
    check(
      fallback.headers.get('content-type')?.includes('text/html') &&
        (await fallback.text()).includes('id="root"'),
      'The staging Auth callback did not serve the app shell.',
    );
  }
  report('Frontend serves both Auth callback routes');

  // Inspect only this dedicated staging project's first page. Refuse to send
  // if the inbox already belongs to any account or the result is inconclusive.
  async function listUsers() {
    const result = await admin(
      'Staging email account lookup',
      '/admin/users?page=1&per_page=100',
    );
    const { users } = await responseJson(
      result,
      'Staging email account lookup',
    );
    const total = result.headers.get('x-total-count');
    check(
      Array.isArray(users) &&
        (total === null
          ? users.length < 100
          : Number(total) === users.length) &&
        !/rel\s*=\s*"?next\b/i.test(result.headers.get('link') ?? ''),
      'Cannot establish a complete staging Auth account listing for the email drill.',
    );
    return users;
  }

  const existingUsers = await listUsers();
  const usesInbox = (user) => user.email?.toLowerCase() === email;
  check(
    !existingUsers.some(usesInbox),
    'The approved inbox already has a staging Auth account. Use a dedicated empty test account.',
  );
  check(
    fixtureRoles.every((role) =>
      existingUsers.some(
        (user) =>
          user.email?.toLowerCase() === fixtureEmail(role) &&
          user.app_metadata?.flow_fixture === fixtureTag &&
          user.app_metadata?.flow_fixture_role === role,
      ),
    ),
    'The email drill requires all three tagged synthetic fixture accounts in the approved staging project.',
  );
  const settings = await auth('Email drill settings', '/settings');
  const authSettings = await responseJson(settings, 'Email drill settings');
  check(
    authSettings.disable_signup === false &&
      authSettings.mailer_autoconfirm === false &&
      authSettings.external?.email === true,
    'Open email signup with required confirmation for the authorized staging email window.',
  );

  function temporaryPassword() {
    return `Aa1!${randomBytes(24).toString('base64url')}`;
  }

  const marker = randomUUID();
  const ownsAccount = (user) =>
    usesInbox(user) && user.user_metadata?.staging_auth_smoke_run === marker;
  const password = temporaryPassword();
  const signupRedirect = new URL(SIGNUP_PATH, appOrigin);
  signupRedirect.searchParams.set('returnTo', RETURN_TO);
  const recoveryRedirect = new URL(RECOVERY_PATH, appOrigin);
  const cancellation = new AbortController();
  const cancel = () =>
    cancellation.abort(new SmokeError('The email drill was interrupted.'));
  process.on('SIGINT', cancel);
  try {
    const response = await auth(
      'Signup email request',
      `/signup?${new URLSearchParams({ redirect_to: signupRedirect.href })}`,
      {
        method: 'POST',
        body: { email, password, data: { staging_auth_smoke_run: marker } },
      },
    );
    const signup = await responseJson(response, 'Signup email request');
    const user = signup?.user ?? signup;
    check(
      user &&
        ownsAccount(user) &&
        UUID.test(user?.id ?? '') &&
        !signup?.access_token &&
        !user.email_confirmed_at,
      'Signup did not return a new staging Auth account awaiting email confirmation.',
    );
    const signupAcceptedAt = Date.now();
    report('Supabase accepted the staging signup email request');
    await verifyEmailLink(
      auth,
      appOrigin,
      SIGNUP_PATH,
      'signup',
      email,
      user.id,
      signupAcceptedAt,
      cancellation.signal,
    );
    const initialSession = await signIn(
      auth,
      email,
      password,
      'Confirmed signup sign-in',
    );
    check(
      initialSession.id === user.id,
      'Confirmed signup sign-in returned an unexpected account.',
    );
    report('Confirmed staging account can sign in with its initial password');

    const emailWait = EMAIL_INTERVAL_MS - (Date.now() - signupAcceptedAt);
    if (emailWait > 0) {
      console.log(
        `Waiting ${Math.ceil(emailWait / 1000)}s for the staging per-user email interval.`,
      );
      await delay(emailWait, undefined, { signal: cancellation.signal }).catch(
        (error) => {
          throw cancellation.signal.reason ?? error;
        },
      );
    }
    cancellation.signal.throwIfAborted();
    const recovery = await auth(
      'Recovery email request',
      `/recover?${new URLSearchParams({ redirect_to: recoveryRedirect.href })}`,
      {
        method: 'POST',
        body: { email },
      },
    );
    await recovery.body?.cancel().catch(() => undefined);
    const recoveryAcceptedAt = Date.now();
    report('Supabase accepted the staging recovery email request');
    const recovered = await verifyEmailLink(
      auth,
      appOrigin,
      RECOVERY_PATH,
      'recovery',
      email,
      user.id,
      recoveryAcceptedAt,
      cancellation.signal,
    );
    const updatedPassword = temporaryPassword();
    const updated = await auth('Recovery password update', '/user', {
      method: 'PUT',
      token: recovered.token,
      body: { password: updatedPassword },
    });
    await updated.body?.cancel().catch(() => undefined);
    const updatedSession = await signIn(
      auth,
      email,
      updatedPassword,
      'Changed-password sign-in',
    );
    check(
      updatedSession.id === user.id,
      'Changed-password sign-in returned an unexpected account.',
    );

    const former = await auth(
      'Old password denial',
      '/token?grant_type=password',
      {
        method: 'POST',
        body: { email, password },
        status: [400, 401, 403],
      },
    );
    const denial = await responseJson(former, 'Old password denial');
    check(
      (denial?.code ?? denial?.error_code) === 'invalid_credentials',
      'The old password did not fail as invalid credentials.',
    );
    cancellation.signal.throwIfAborted();
    report('Changed password accepted and old password rejected');
  } finally {
    try {
      // The run marker also covers a request accepted by Auth when the client
      // lost the signup response. Never remove an account selected by email alone.
      const matches = (await listUsers()).filter(ownsAccount);
      check(
        matches.length <= 1,
        'The email drill account could not be uniquely identified for cleanup.',
      );
      const [user] = matches;
      if (user) {
        check(
          UUID.test(user.id),
          'The email drill account had an unexpected identifier.',
        );
        const path = `/admin/users/${user.id}`;
        const removed = await admin('Email drill account cleanup', path, {
          method: 'DELETE',
          body: { should_soft_delete: false },
          status: [200, 204],
        });
        await removed.body?.cancel().catch(() => undefined);
        const readback = await admin('Email drill cleanup readback', path, {
          status: [404],
        });
        await readback.body?.cancel().catch(() => undefined);
        report('Temporary email drill account removed and deletion confirmed');
      }
    } catch (error) {
      console.error(
        error instanceof SmokeError
          ? error.message
          : 'Email drill account cleanup failed.',
      );
      console.error(
        'Review the approved inbox account in the staging Auth dashboard before rerunning.',
      );
      process.exitCode = 1;
    } finally {
      process.off('SIGINT', cancel);
    }
  }
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log(
      'node scripts/staging/auth-smoke.mjs <path-to-.env.staging.local> [--email]',
    );
    console.log(
      'Default mode checks staging fixture sign-in and app permissions. --email runs the separately authorized inbox drill.',
    );
    return;
  }
  const [file, mode] = args;
  check(
    file &&
      !file.startsWith('-') &&
      (args.length === 1 || (args.length === 2 && mode === '--email')),
    'Supply an explicit staging environment file and optionally --email.',
  );
  check(
    process.env.NODE_TLS_REJECT_UNAUTHORIZED !== '0',
    'TLS certificate verification is required.',
  );
  let env;
  let authOrigin;
  try {
    env = loadStagingEnv(file);
    ({ authOrigin } = approvedStagingTarget(env));
  } catch (error) {
    throw new SmokeError(error.message);
  }
  const issuer = `${authOrigin}/auth/v1`;
  const auth = authClient(
    issuer,
    setting(
      env,
      'FLOW_STAGING_SUPABASE_PUBLISHABLE_KEY',
      /^sb_publishable_[\w-]+$/,
    ),
  );
  if (mode === '--email') {
    const admin = authClient(
      issuer,
      setting(env, 'FLOW_STAGING_SUPABASE_SECRET_KEY', /^sb_secret_[\w-]+$/),
    );
    await smokeEmail(env, auth, admin);
  } else {
    await smokeApi(env, auth);
  }
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(
    error instanceof SmokeError
      ? error.message
      : 'Unexpected staging auth smoke failure.',
  );
  process.exitCode = 1;
}
