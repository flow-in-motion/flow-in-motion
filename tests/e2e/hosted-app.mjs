import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { checkAvailability, openStaging, readTarget, request, required } from './hosted-target.mjs';

async function call(send, path, label, status, { method = 'GET', headers, body } = {}) {
  try {
    const response = await send(path, {
      method,
      headers: { ...headers, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (![status].flat().includes(response.status)) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}; expected ${status}`);
    }
    if (response.ok && response.status !== 204) return await response.json();
    await response.body?.cancel();
  } catch (error) {
    const message = /^(?:HTTP \d+; expected [\d,]+|Staging request (?:failed|timed out))$/.test(error.message)
      ? error.message : 'invalid staging response';
    throw new Error(`${label}: ${message}`);
  }
}

// These IDs enter URL paths. Reject missing values and unexpected response types.
function id(record) {
  assert.ok(typeof record?.id === 'string' && /^[\da-f-]{36}$/i.test(record.id), 'Expected a record ID');
  return record.id;
}

export async function runHostedApp({ env = process.env, report = () => {}, browser } = {}) {
  const target = readTarget(env);
  const { app, auth } = target;
  const secret = required(env, 'FLOW_QA_AUTH_SECRET_KEY');
  const publishable = required(env, 'FLOW_QA_AUTH_PUBLISHABLE_KEY');
  assert.ok(secret.startsWith('sb_secret_'), 'Use the isolated staging Auth secret key');
  assert.ok(publishable.startsWith('sb_publishable_'), 'Use the isolated staging Auth publishable key');
  const adminHeaders = { apikey: secret };
  const passwordHeaders = { apikey: publishable };
  const run = randomUUID().slice(0, 12);
  const fixtures = [];
  const stagingRequest = await openStaging(target, env, report);
  const authRequest = (path, opts) => request(auth, path, opts);
  report(`Synthetic fixture run: ${run}`);

  const appCall = (label, path, status, person, method, body) => call(
    stagingRequest, `/api/v1${path}`, label, status,
    { method, body, headers: person ? { Authorization: `Bearer ${person.token}` } : {} },
  );

  async function signIn(person, expected = 200, password = person.password) {
    const session = await call(authRequest, '/auth/v1/token?grant_type=password',
      `Password sign-in for ${person.role}`, expected, {
        method: 'POST',
        headers: passwordHeaders,
        body: { email: person.email, password },
      });
    if (expected === 200) {
      assert.ok(typeof session?.access_token === 'string', 'Missing access token');
      assert.ok(session.user?.id === person.authId, 'Unexpected synthetic Auth identity');
      person.token = session.access_token;
    }
  }

  async function createPerson(role) {
    const person = {
      role,
      email: `flow-qa-${run}-${role}@example.invalid`,
      password: `Flow-Qa!${randomUUID()}`,
    };
    fixtures.push(person);
    const result = await call(authRequest, '/auth/v1/admin/users', `Create ${role} Auth fixture`, [200, 201], {
      method: 'POST',
      headers: adminHeaders,
      body: { email: person.email, password: person.password, email_confirm: true },
    });
    const created = result?.user ?? result;
    assert.ok(created?.email === person.email, 'Auth returned a different fixture email');
    person.authId = id(created);
    await signIn(person);
    // Mark the attempt before the request, since a timeout can follow a commit.
    person.appRegistrationAttempted = true;
    const profile = await appCall(`Provision ${role} profile`, '/me', 200, person);
    assert.ok(profile?.email === person.email, 'Unexpected synthetic profile email');
    person.profileId = id(profile);
    return person;
  }

  async function removePerson(person) {
    if (person.deleted) return;
    if (!person.authId) throw new Error('Auth creation could not be reconciled safely');
    if (!person.appRegistrationAttempted) {
      await call(authRequest, `/auth/v1/admin/users/${person.authId}`, `Remove Auth-only ${person.role}`,
        [200, 204], { method: 'DELETE', headers: adminHeaders });
    } else {
      await signIn(person);
      await appCall(`Delete ${person.role} account`, '/me', 204, person, 'DELETE');
    }
    person.deleted = true;
    await call(authRequest, `/auth/v1/admin/users/${person.authId}`, `Confirm ${person.role} Auth removal`,
      404, { headers: adminHeaders });
  }

  async function issueInvitation(path, owner, recipient) {
    const draft = await appCall('Draft invitation', path, 201, owner, 'POST', { email: recipient.email });
    assert.ok(!draft.token && !draft.acceptanceToken, 'Draft exposed an invitation token');
    const sent = await appCall('Issue invitation link', `${path}/${id(draft)}/send`, 201, owner, 'POST');
    assert.ok(/^[A-Za-z0-9_-]+$/.test(sent?.acceptanceToken ?? ''), 'Missing invitation token');
    return { path: `/invitations/${sent.acceptanceToken}`, id: draft.id };
  }

  await checkAvailability(stagingRequest, report);
  const authSettings = await call(authRequest, '/auth/v1/settings', 'Staging Auth settings', 200,
    { headers: passwordHeaders });
  assert.ok(authSettings?.disable_signup === true && authSettings.external?.anonymous_users === false &&
    authSettings.external.email === true, 'Staging Auth enrollment settings are unsafe or incomplete');
  for (const path of ['/sign-in', '/calendar']) {
    const response = await stagingRequest(path);
    const html = await response.text();
    const noindex = /\bnoindex\b/i.test(response.headers.get('x-robots-tag') ?? '');
    assert.ok(response.ok && html.includes('id="root"') && noindex, `Staging SPA or noindex header missing at ${path}`);
    if (path === '/sign-in') {
      const asset = /src="(\/assets\/[a-zA-Z0-9_.-]+\.js)"/.exec(html)?.[1];
      assert.ok(asset, 'Staging SPA shell did not reference a compiled script');
      const denied = await request(app, asset);
      await denied.body?.cancel();
      assert.ok(denied.status === 401, 'Staging access gate did not protect the compiled asset');
      const allowed = await stagingRequest(asset);
      await allowed.body?.cancel();
      assert.ok(allowed.ok, 'Staging compiled asset was unavailable after unlocking');
    }
  }
  await appCall('Anonymous profile is denied', '/me', 401);
  await appCall('Invalid session is denied', '/me', 401, { token: 'invalid-test-session' });
  report('Gated SPA routes and assets, indexing header and bearer protection passed');

  let failure;
  try {
    const owner = await createPerson('owner');
    const invitee = await createPerson('invitee');
    await signIn(owner, 400, `Invalid!${randomUUID()}`);
    const workspace = await appCall('Create workspace', '/workspaces', 201, owner, 'POST',
      { name: `QA workspace ${run}` });
    const scope = `/tenant/${id(workspace)}`;
    const projectTitle = `QA project ${run}`;
    const project = await appCall('Create project', `${scope}/projects`, 201, owner, 'POST',
      { title: projectTitle });
    const paper = await appCall('Create owned paper for the deletion regression', `${scope}/modules`,
      201, owner, 'POST', { shortTitle: `QA paper ${run}`, projectId: id(project) });
    const task = await appCall('Create project task', `${scope}/tasks`, 201, owner, 'POST',
      { title: `QA task ${run}`, projectId: id(project), visibility: 'Shared' });
    const sibling = await appCall('Create uninvited sibling task', `${scope}/tasks`, 201, owner, 'POST',
      { title: `QA sibling ${run}`, projectId: id(project), visibility: 'Shared' });
    await appCall('Nonmember cannot list projects', `${scope}/projects`, 403, invitee);
    await appCall('Uninvited task is hidden', `/me/tasks/${id(task)}`, 404, invitee);

    const invitations = `${scope}/tasks/${id(task)}/invitations`;
    const { path: invitePath } = await issueInvitation(invitations, owner, invitee);
    const preview = await appCall('Preview task invitation', invitePath, 200);
    assert.ok(preview.type === 'task' && !preview.token && !preview.acceptanceToken,
      'Invitation preview lacked task type or exposed a token');
    const acceptPath = `${invitePath}/accept`;
    await appCall('Anonymous acceptance denied', acceptPath, 401, null, 'POST');
    await appCall('Wrong recipient denied', acceptPath, 403, owner, 'POST');
    await appCall('Intended recipient accepts', acceptPath, 201, invitee, 'POST');
    await appCall('Invitation token cannot be replayed', acceptPath, [409, 410], invitee, 'POST');
    const opened = await appCall('Invitee can open the task', `/me/tasks/${id(task)}`, 200, invitee);
    assert.ok(opened.id === task.id && !JSON.stringify(opened).includes(projectTitle),
      'Invitation leaked parent data or opened the wrong task');
    await appCall('Parent project stays hidden', `/me/projects/${id(project)}`, 404, invitee);
    await appCall('Sibling task stays hidden', `/me/tasks/${id(sibling)}`, 404, invitee);
    await appCall('Invitee cannot manage invitations', invitations, 403, invitee);
    await appCall('Owner removes accepted access through the task roster',
      `${scope}/tasks/${id(task)}/members/${invitee.profileId}`, 200, owner, 'DELETE');
    await appCall('Revoked task is hidden again', `/me/tasks/${id(task)}`, 404, invitee);
    const pendingPath = `${scope}/tasks/${id(sibling)}/invitations`;
    const pending = await issueInvitation(pendingPath, owner, invitee);
    await appCall('Owner revokes pending task link', `${pendingPath}/${pending.id}`, 200, owner, 'DELETE');
    await appCall('Revoked link cannot be accepted', `${pending.path}/accept`, 404, invitee, 'POST');

    const note = await appCall('Create a note attached to the private paper', `${scope}/notes`, 201,
      owner, 'POST', { title: `QA note ${run}`, visibility: 'Shared', moduleId: id(paper) });
    const noteScope = `${scope}/notes/${id(note)}`;
    const noteInvite = await issueInvitation(`${noteScope}/invitations`, owner, invitee);
    await appCall('Recipient accepts a paper-linked note invitation', `${noteInvite.path}/accept`,
      201, invitee, 'POST');
    await appCall('Invitee can open the note', `/me/notes/${id(note)}`, 200, invitee);
    await appCall('Parent paper stays hidden', `/me/modules/${id(paper)}`, 404, invitee);
    await appCall('Owner revokes note access', `${noteScope}/members/${invitee.profileId}`, 200, owner, 'DELETE');
    await appCall('Revoked note is hidden', `/me/notes/${id(note)}`, 404, invitee);
    report('Password auth, workspace isolation, and task and note sharing passed');

    const active = await appCall('Dashboard workspace', '/workspaces/current', 200, owner);
    assert.ok(active.id === workspace.id, 'Dashboard selected the wrong workspace');
    for (const [resource, expected] of [['projects', project], ['modules', paper], ['tasks', task]]) {
      const collection = await appCall(`Read dashboard ${resource}`, `${scope}/${resource}`, 200, owner);
      assert.ok(collection?.data?.some((row) => row.id === expected.id), `Dashboard lacked seeded ${resource}`);
    }
    const calendar = `${scope}/calendar-events`;
    const eventTitle = `QA milestone ${run}`;
    const date = new Date().toISOString().slice(0, 8) + '15';
    const event = await appCall('Create calendar event', calendar, 201, owner, 'POST',
      { title: eventTitle, eventDate: date });
    const eventPath = `${calendar}/${id(event)}`;
    const changedTitle = `${eventTitle} updated`;
    await appCall('Edit calendar event', eventPath, 200, owner, 'PATCH', { title: changedTitle });
    const events = await appCall('Read calendar events', calendar, 200, owner);
    assert.ok(events?.data?.some((row) =>
      row.id === event.id && row.title === changedTitle && row.eventDate === date), 'Calendar did not retain the edit');
    await appCall('Nonmember cannot view calendar', calendar, 403, invitee);
    await appCall('Nonmember cannot delete calendar event', eventPath, 403, invitee, 'DELETE');
    if (browser) await browser({
      target, owner, invitee, workspaceId: workspace.id, eventTitle: changedTitle, date, report,
      accessPassword: required(env, 'FLOW_QA_ACCESS_PASSWORD'),
    });
    await appCall('Delete calendar event', eventPath, 200, owner, 'DELETE');
    const remaining = await appCall('Read calendar after deletion', calendar, 200, owner);
    assert.ok(Array.isArray(remaining.data) && !remaining.data.some((row) => row.id === event.id),
      'Deleted calendar event is still visible');
    report('Dashboard data sources and calendar lifecycle passed');

    await removePerson(owner);
    await appCall('Deleted account old token is denied', '/me', 401, owner);
    await signIn(owner, 400);
    report('Account with owned project and paper was deleted and cannot sign in');
  } catch (error) {
    failure = error;
  } finally {
    const failedCleanup = [];
    for (const person of fixtures.reverse()) {
      try {
        await removePerson(person);
      } catch {
        failedCleanup.push(person.profileId ? `${person.email} (app ID ${person.profileId})` : person.email);
      }
    }
    if (failedCleanup.length) {
      const cleanup = new Error(`Cleanup failed for ${failedCleanup.join(', ')} in fixture run ${run}`);
      failure = failure ? new AggregateError([failure, cleanup], cleanup.message) : cleanup;
    }
  }
  if (failure) throw failure;
}
