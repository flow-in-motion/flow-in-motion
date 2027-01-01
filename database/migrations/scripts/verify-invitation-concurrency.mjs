import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";

async function beginAs(client, user, tenant) {
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '8s'");
  await client.query(
    "SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true)",
    [user, tenant],
  );
}

const kinds = {
  project: { roster: "project_collaborators", scenarios: ["reissue", "close", "accept", "leave"], role: true },
  module: { roster: "module_collaborators", scenarios: ["reissue", "close", "accept"], role: true },
  task: { roster: "task_members", scenarios: ["reissue", "close", "accept"] },
  note: { roster: "note_members", scenarios: ["reissue", "close", "accept"] },
};

async function createUser(client, name) {
  const id = randomUUID();
  await beginAs(client, id, "");
  await client.query("INSERT INTO public.users (id, email, display_name) VALUES ($1, $2, $3)",
    [id, id + "@example.invalid", name]);
  await client.query("COMMIT");
  return id;
}

async function fixture(client) {
  const recipient = await createUser(client, "Invitee");
  const leaver = await createUser(client, "Departing invitee");
  const owner = await createUser(client, "Owner");
  const tenant = randomUUID();
  await beginAs(client, owner, tenant);
  await client.query("INSERT INTO public.tenants (id, owner_user_id, name, slug) VALUES ($1, $2, 'Invitation concurrency', $3)", [tenant, owner, tenant]);
  const { rows } = await client.query(
    "SELECT id, value FROM public.\"enum\" WHERE category IN ('visibility', 'project_role') AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL");
  const ids = Object.fromEntries(rows.map(({ id, value }) => [value, id]));
  const targets = {};
  for (const [kind, { scenarios, role }] of Object.entries(kinds)) {
    targets[kind] = {};
    for (const scenario of scenarios) {
      const id = randomUUID();
      const member = scenario === "leave" ? leaver : recipient;
      if (kind === "project") {
        await client.query("INSERT INTO public.projects (id, tenant_id, user_id, title) VALUES ($1, $2, $3, $4)",
          [id, tenant, owner, scenario]);
      } else if (kind === "module") {
        await client.query("INSERT INTO public.modules (id, tenant_id, created_by, title) VALUES ($1, $2, $3, $4)",
          [id, tenant, owner, scenario]);
      } else {
        await client.query(`INSERT INTO public.${kind}s (id, tenant_id, created_by, title, visibility_id) VALUES ($1, $2, $3, $4, $5)`,
          [id, tenant, owner, scenario, ids.Shared]);
      }
      const token = randomUUID();
      const { rows: [invite] } = await client.query(
        `INSERT INTO public.${kind}_invitations (${kind}_id, invited_by, email, token, status, expires_at${role ? ", role" : ""})
         VALUES ($1, $2, $3, $4, 'pending', now() + interval '1 hour'${role ? ", 'Collaborator'" : ""}) RETURNING id`,
        [id, owner, (member + "@example.invalid").toUpperCase(), token],
      );
      targets[kind][scenario] = { kind, id, member, invitation: invite.id, token };
    }
  }
  await client.query("COMMIT");
  return { owner, recipient, leaver, tenant, ids, targets };
}

async function prepareAcceptance(client, fixture, target) {
  await beginAs(client, target.member, "");
  const { rows: [metadata] } = await client.query(
    "SELECT tenant_id, title FROM public.resolve_invitation_target($1, $2)",
    [target.kind, target.token],
  );
  assert.equal(metadata?.tenant_id, fixture.tenant);
  await client.query("SELECT set_config('app.accepting_invitation_token', $1, true)", [target.token]);
}

function insertMember(client, fixture, target) {
  const { roster, role } = kinds[target.kind];
  return client.query(`INSERT INTO public.${roster} (tenant_id, ${target.kind}_id, user_id${role ? ", role_id" : ""})
    VALUES ($1, $2, $3${role ? ", $4" : ""}) RETURNING id`,
  [fixture.tenant, target.id, target.member, ...(role ? [fixture.ids.Collaborator] : [])]);
}

function acknowledge(client, target) {
  return client.query(`UPDATE public.${target.kind}_invitations SET status = 'accepted' WHERE id = $1 RETURNING id`,
    [target.invitation]);
}

function closeTarget(client, fixture, target) {
  const [column, value] = kinds[target.kind].role
    ? ["archived_at", new Date()] : ["visibility_id", fixture.ids.Private];
  return client.query(`UPDATE public.${target.kind}s SET ${column} = $1 WHERE id = $2`, [value, target.id]);
}

async function isBlocked(blocker, waiter) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const { rows: [locks] } = await blocker.query(
      "SELECT $1::integer = ANY(pg_blocking_pids($2::integer)) AS blocked",
      [blocker.processID, waiter.processID],
    );
    if (locks.blocked) return true;
    await setTimeout(20);
  }
  return false;
}

async function assertWaitsThenDenies(observer, blocked, observation) {
  const result = observation.then(() => null, (error) => error);
  let waited = false;
  try {
    waited = await isBlocked(observer, blocked);
  } finally {
    await observer.query("COMMIT");
  }
  const failure = await result;
  await blocked.query("ROLLBACK");
  assert(waited, "Expected the competing transaction to wait for the relevant row lock");
  assert.equal(failure?.code, "42501", "A stale invitation loses the race without granting membership");
}

// The invitee holds the resource, invitation and account locks until commit.
async function assertAccountDeletionRace(owner, invitee, seed) {
  const target = seed.targets.project.leave;
  const requestDeletion = () => owner.query(
    "UPDATE public.users SET status = 'deletion_pending' WHERE id = $1 AND status = 'active' RETURNING id", [seed.leaver]);

  // Deletion first: acceptance fails fast instead of waiting on the account.
  await prepareAcceptance(invitee, seed, target);
  await beginAs(owner, seed.leaver, "");
  assert.equal((await requestDeletion()).rowCount, 1);
  await assert.rejects(insertMember(invitee, seed, target), { code: "55P03" });
  await invitee.query("ROLLBACK");
  await owner.query("ROLLBACK");

  // Acceptance first: deletion waits, then removes the new membership.
  await prepareAcceptance(invitee, seed, target);
  assert.equal((await insertMember(invitee, seed, target)).rowCount, 1);
  await beginAs(owner, seed.leaver, "");
  const pending = requestDeletion();
  pending.catch(() => {});
  assert(await isBlocked(invitee, owner), "Deletion must wait for an acceptance already in progress");
  assert.equal((await acknowledge(invitee, target)).rowCount, 1);
  await invitee.query("COMMIT");
  assert.equal((await pending).rowCount, 1);
  await owner.query("COMMIT");

  await beginAs(owner, seed.leaver, "");
  assert.equal((await owner.query("DELETE FROM public.users WHERE id = $1 AND status = 'deletion_pending'", [seed.leaver])).rowCount, 1);
  await owner.query("COMMIT");
  await beginAs(owner, seed.owner, seed.tenant);
  assert.equal((await owner.query("SELECT 1 FROM public.project_collaborators WHERE project_id = $1", [target.id])).rowCount, 0);
  assert.equal((await owner.query("SELECT 1 FROM public.project_invitations WHERE id = $1", [target.invitation])).rowCount, 0);
  await owner.query("ROLLBACK");
}

export async function verifyInvitationConcurrency(connectRuntime) {
  const owner = await connectRuntime();
  let invitee;
  try {
    invitee = await connectRuntime();
    const seed = await fixture(owner);
    const { reissue: previewed } = seed.targets.task;

    // A preview with possession of the token may read the title, but gets
    // no workspace identifier. A batch title request requires recipient context.
    await beginAs(invitee, "", "");
    const preview = await invitee.query("SELECT tenant_id, title FROM public.resolve_invitation_target('task', $1)", [previewed.token]);
    assert.deepEqual(preview.rows, [{ tenant_id: null, title: "reissue" }]);
    for (const [kind, token] of [["task", randomUUID()], ["note", previewed.token]]) {
      const unrelated = await invitee.query("SELECT * FROM public.resolve_invitation_target($1, $2)", [kind, token]);
      assert.deepEqual(unrelated.rows, []);
    }
    await invitee.query("ROLLBACK");

    for (const [kind, { roster }] of Object.entries(kinds)) {
      const { reissue, close, accept } = seed.targets[kind];
      await prepareAcceptance(invitee, seed, reissue);
      await beginAs(owner, seed.owner, seed.tenant);
      await owner.query(`UPDATE public.${kind}_invitations SET token = $1 WHERE id = $2`, [randomUUID(), reissue.invitation]);
      await assertWaitsThenDenies(owner, invitee, insertMember(invitee, seed, reissue));

      await prepareAcceptance(invitee, seed, close);
      await beginAs(owner, seed.owner, seed.tenant);
      assert.equal((await closeTarget(owner, seed, close)).rowCount, 1);
      await assertWaitsThenDenies(owner, invitee, insertMember(invitee, seed, close));

      await prepareAcceptance(owner, seed, accept);
      await prepareAcceptance(invitee, seed, accept);
      assert.equal((await insertMember(owner, seed, accept)).rowCount, 1);
      assert.equal((await acknowledge(owner, accept)).rowCount, 1);
      await assertWaitsThenDenies(owner, invitee, insertMember(invitee, seed, accept));

      await beginAs(owner, seed.owner, seed.tenant);
      const { rows } = await owner.query(`SELECT ${kind}_id AS id FROM public.${roster} WHERE user_id = $1`, [seed.recipient]);
      assert.deepEqual(rows, [{ id: accept.id }], kind);
      await owner.query("ROLLBACK");
    }
    await assertAccountDeletionRace(owner, invitee, seed);
    console.log("Concurrent reissue, closure, single acceptance and account deletion verified for all invitation kinds.");
  } finally {
    await Promise.all([owner.end(), invitee?.end()]);
  }
}
