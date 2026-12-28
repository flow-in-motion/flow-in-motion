import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout } from "node:timers/promises";

const invitationScopes = [
  { table: "invitations", target: "tenant", column: "tenant_id", role: "member" },
  { table: "project_invitations", target: "project", column: "project_id", role: "collaborator" },
  { table: "module_invitations", target: "paper", column: "module_id", role: "collaborator" },
  { table: "task_invitations", target: "task", column: "task_id" },
  { table: "note_invitations", target: "note", column: "note_id" },
];
const [tenantInvitation, , paperInvitation] = invitationScopes;
const unavailableAccount = { code: "23514", message: "Invitation account is unavailable" };

async function context(client, account, tenant = "") {
  await client.query(`SELECT set_config('app.current_user_id', $1, true),
                             set_config('app.current_tenant_id', $2, true)`,
  [account?.id ?? "", tenant]);
}

async function createAccount(client, email) {
  const id = randomUUID();
  const account = { id, email: email ?? `${id}@example.invalid`, authId: randomUUID() };
  await context(client, account);
  await client.query(`INSERT INTO public.users (id, email, display_name, external_auth_id)
                      VALUES ($1, $2, 'Synthetic deletion fixture', $3)`,
  [id, account.email, account.authId]);
  return account;
}

async function createTargets(client, owner) {
  const tenant = randomUUID();
  const project = randomUUID();
  const paper = randomUUID();
  const task = randomUUID();
  const note = randomUUID();
  await context(client, owner, tenant);
  await client.query(`INSERT INTO public.tenants (id, owner_user_id, name, slug)
                      VALUES ($1, $2, 'Deletion fixture workspace', $3)`, [tenant, owner.id, tenant]);
  await client.query(`INSERT INTO public.projects (id, tenant_id, user_id, title)
                      VALUES ($1, $2, $3, 'Deletion fixture project')`, [project, tenant, owner.id]);
  await client.query(`INSERT INTO public.modules (id, tenant_id, project_id, created_by, title)
                      VALUES ($1, $2, $3, $4, 'Deletion fixture paper')`, [paper, tenant, project, owner.id]);
  for (const [table, id] of [["tasks", task], ["notes", note]]) {
    await client.query(`INSERT INTO public.${table} (id, tenant_id, created_by, title, visibility_id)
                        SELECT $1, $2, $3, 'Deletion fixture work', e.id
                        FROM public."enum" e
                        WHERE e.category = 'visibility' AND e.value = 'Shared' AND e.tenant_id IS NULL`,
    [id, tenant, owner.id]);
  }
  return { tenant, project, paper, task, note };
}

async function invite(client, scope, targets, sender, email, status = "pending") {
  const id = randomUUID();
  const values = [id, targets[scope.target], sender.id, email, status, status === "draft" ? null : randomUUID()];
  if (scope.role) values.push(scope.role);
  await client.query(`INSERT INTO public.${scope.table}
                      (id, ${scope.column}, invited_by, email, status, token, expires_at${scope.role ? ", role" : ""})
                      VALUES ($1, $2, $3, $4, $5, $6,
                        CASE WHEN $5 = 'draft' THEN NULL ELSE now() + interval '1 day' END${scope.role ? ", $7" : ""})`,
  values);
  return id;
}

function markPending(client, account) {
  return client.query(`UPDATE public.users SET status = 'deletion_pending'
                       WHERE id = $1 AND external_auth_id = $2 AND status = 'active'
                       RETURNING id`, [account.id, account.authId]);
}

function deletePending(client, account) {
  return client.query(`DELETE FROM public.users WHERE id = $1 AND status = 'deletion_pending'
                       RETURNING id`, [account.id]);
}

function lockPending(client, account) {
  return client.query(`SELECT id FROM public.users WHERE id = $1 AND status = 'deletion_pending'
                       FOR UPDATE`, [account.id]);
}

async function assertInvitations(client, table, ids, expected) {
  const { rows } = await client.query(`SELECT id FROM public.${table} WHERE id = ANY($1::uuid[])`, [ids]);
  assert.deepEqual(rows.map(({ id }) => id).sort(), [...expected].sort(), table);
}

async function denied(client, operation, error = unavailableAccount) {
  await client.query("SAVEPOINT invitation_rejection");
  try {
    await assert.rejects(operation, error);
  } finally {
    await client.query("ROLLBACK TO SAVEPOINT invitation_rejection");
    await client.query("RELEASE SAVEPOINT invitation_rejection");
  }
}

// The caller owns the transaction and rolls the fixtures back.
export async function verifyAccountDeletionSecurity(client) {
  const owner = await createAccount(client);
  const account = await createAccount(client);
  const owned = await createTargets(client, owner);
  const sentFrom = await createTargets(client, account);
  const fixtures = [];
  const unrelatedEmail = `${randomUUID()}@example.invalid`;
  for (const scope of invitationScopes) {
    await context(client, owner, owned.tenant);
    const received = await invite(client, scope, owned, owner, account.email.toUpperCase());
    const unrelated = await invite(client, scope, owned, owner, unrelatedEmail);
    await context(client, account, sentFrom.tenant);
    const sent = await invite(client, scope, sentFrom, account, owner.email);
    fixtures.push({ ...scope, received, unrelated, sent });
  }

  const sentDraft = await invite(client, paperInvitation, sentFrom, account, owner.email, "draft");
  await context(client, owner, owned.tenant);
  const receivedDraft = await invite(client, paperInvitation, owned, owner, account.email, "draft");
  await denied(client, () => invite(client, tenantInvitation, owned, account, unrelatedEmail), { code: "42501" });

  await context(client, account);
  const [tenantRow, , paperRow] = fixtures;
  await denied(client, () => invite(client, tenantInvitation, owned, account, account.email), { code: "42501" });
  await assertInvitations(client, tenantRow.table, [tenantRow.received], [tenantRow.received]);
  assert.equal((await client.query("UPDATE public.invitations SET status = 'accepted' WHERE id = $1",
    [tenantRow.received])).rowCount, 0);
  await client.query("SAVEPOINT recipient_policy");
  assert.equal((await client.query("DELETE FROM public.invitations WHERE id = $1", [tenantRow.received])).rowCount, 1);
  assert.equal((await client.query("DELETE FROM public.module_invitations WHERE id = $1", [paperRow.received])).rowCount, 0);
  await client.query("ROLLBACK TO SAVEPOINT recipient_policy");
  await client.query("RELEASE SAVEPOINT recipient_policy");

  // Unscoped roster/provisioning reads do not confer deletion permission.
  await context(client, null);
  assert.equal((await client.query("SELECT id FROM public.users WHERE id = $1", [account.id])).rowCount, 1);
  assert.equal((await client.query("DELETE FROM public.users WHERE id = $1", [account.id])).rowCount, 0);
  assert.equal((await markPending(client, { ...account, authId: randomUUID() })).rowCount, 0);
  assert.equal((await markPending(client, account)).rowCount, 1);
  assert.equal((await markPending(client, account)).rowCount, 0);

  for (const scope of fixtures) {
    await context(client, owner, owned.tenant);
    await denied(client, () => invite(client, scope, owned, owner, account.email.toUpperCase()));
    await context(client, account, sentFrom.tenant);
    await denied(client, () => invite(client, scope, sentFrom, account, unrelatedEmail));
  }
  await context(client, owner, owned.tenant);
  const sendDraft = (id) => client.query(`UPDATE public.module_invitations
    SET status = 'pending', token = $1, expires_at = now() + interval '1 day' WHERE id = $2`, [randomUUID(), id]);
  await denied(client, () => sendDraft(receivedDraft));
  await denied(client, () => client.query("UPDATE public.module_invitations SET status = 'accepted' WHERE id = $1",
    [paperRow.sent]));
  await context(client, account, sentFrom.tenant);
  await denied(client, () => sendDraft(sentDraft));
  assert.equal((await client.query("UPDATE public.module_invitations SET status = 'revoked', token = NULL WHERE id = $1",
    [paperRow.sent])).rowCount, 1);
  await context(client, owner, owned.tenant);
  await denied(client, () => client.query("UPDATE public.module_invitations SET email = $1 WHERE id = $2",
    [account.email.toUpperCase(), paperRow.unrelated]));
  await denied(client, () => client.query("UPDATE public.module_invitations SET email = $1 WHERE id = $2",
    [unrelatedEmail, paperRow.received]));

  await client.query("SAVEPOINT duplicate_account");
  await createAccount(client, account.email.toUpperCase());
  await context(client, account);
  await denied(client, () => deletePending(client, account), {
    code: "23514", message: "Resolve duplicate case-insensitive account emails before deleting this account",
  });
  assert.equal((await lockPending(client, account)).rowCount, 1);
  await context(client, owner, owned.tenant);
  for (const row of fixtures) {
    await assertInvitations(client, row.table, [row.received], [row.received]);
  }
  await client.query("ROLLBACK TO SAVEPOINT duplicate_account");
  await client.query("RELEASE SAVEPOINT duplicate_account");

  await context(client, account);
  await client.query("SAVEPOINT failed_cleanup");
  assert.equal((await deletePending(client, account)).rowCount, 1);
  await context(client, owner, owned.tenant);
  for (const row of fixtures) {
    await assertInvitations(client, row.table, [row.received, row.sent, row.unrelated], [row.unrelated]);
  }
  await client.query("ROLLBACK TO SAVEPOINT failed_cleanup");
  await client.query("RELEASE SAVEPOINT failed_cleanup");
  assert.equal((await lockPending(client, account)).rowCount, 1);

  await context(client, owner, owned.tenant);
  for (const row of fixtures) {
    await assertInvitations(client, row.table, [row.received, row.sent, row.unrelated],
      [row.received, row.sent, row.unrelated]);
  }
  await context(client, account);
  assert.equal((await deletePending(client, account)).rowCount, 1);
  assert.equal((await deletePending(client, account)).rowCount, 0);
  await context(client, owner, owned.tenant);
  for (const row of fixtures) {
    await assertInvitations(client, row.table, [row.received, row.sent, row.unrelated], [row.unrelated]);
  }
}

async function waitForBlock(observer, waiterPid, blockerPid) {
  const deadline = Date.now() + 5000;
  do {
    const { rows: [state] } = await observer.query(
      "SELECT $2::int = ANY(pg_blocking_pids($1)) AS waiting", [waiterPid, blockerPid]);
    if (state.waiting) return;
    await setTimeout(25);
  } while (Date.now() < deadline);
  assert.fail("Expected competing account and invitation operations to wait for the row lock");
}

async function begin(client, account, tenant) {
  await client.query("BEGIN");
  await client.query("SET LOCAL lock_timeout = '10s'");
  await context(client, account, tenant);
}

// Both clients must be connected as the runtime login on the same disposable database.
export async function verifyAccountDeletionConcurrency(connectRuntime) {
  const writer = await connectRuntime();
  let requester;
  let committedAccounts = [];
  try {
    requester = await connectRuntime();
    const [[{ pid: writerPid }], [{ pid: requesterPid }]] = await Promise.all(
      [writer, requester].map(async (client) => (await client.query("SELECT pg_backend_pid() AS pid")).rows));
    await writer.query("BEGIN");
    const owner = await createAccount(writer);
    const first = await createAccount(writer);
    const second = await createAccount(writer);
    const targets = await createTargets(writer, owner);
    const editable = await invite(writer, paperInvitation, targets, owner, `${randomUUID()}@example.invalid`);
    await writer.query("COMMIT");
    committedAccounts = [first, second, owner];

    // An invitation that starts first holds both accounts stable until it commits.
    await begin(writer, owner, targets.tenant);
    const received = await invite(writer, paperInvitation, targets, owner, first.email.toUpperCase());
    await begin(requester, first);
    const pending = markPending(requester, first);
    pending.catch(() => {});
    await waitForBlock(writer, requesterPid, writerPid);
    await writer.query("COMMIT");
    assert.equal((await pending).rowCount, 1);
    await requester.query("COMMIT");

    // An invitation that arrives during a pending transition must recheck after waiting.
    await begin(requester, second);
    assert.equal((await markPending(requester, second)).rowCount, 1);
    await begin(writer, owner, targets.tenant);
    await denied(writer, () => writer.query("UPDATE public.module_invitations SET email = $1 WHERE id = $2",
      [second.email, editable]), { code: "55P03" });
    const racingInvite = invite(writer, paperInvitation, targets, owner, second.email.toUpperCase());
    racingInvite.catch(() => {});
    await waitForBlock(requester, writerPid, requesterPid);
    await requester.query("COMMIT");
    await assert.rejects(racingInvite, unavailableAccount);
    await writer.query("ROLLBACK");

    // Failed cleanup leaves the committed pending request and its data available for retry.
    await begin(requester, first);
    assert.equal((await lockPending(requester, first)).rowCount, 1);
    assert.equal((await deletePending(requester, first)).rowCount, 1);
    await begin(writer, owner, targets.tenant);
    await denied(writer, () => invite(writer, paperInvitation, targets, owner, first.email));
    await writer.query("ROLLBACK");
    await requester.query("ROLLBACK");
    await begin(writer, owner, targets.tenant);
    await assertInvitations(writer, paperInvitation.table, [received], [received]);
    await writer.query("COMMIT");

    // A concurrent retry waits for the same pending row and observes its removal.
    await begin(requester, first);
    assert.equal((await lockPending(requester, first)).rowCount, 1);
    await begin(writer, first);
    const retry = lockPending(writer, first);
    retry.catch(() => {});
    await waitForBlock(requester, writerPid, requesterPid);
    assert.equal((await deletePending(requester, first)).rowCount, 1);
    await requester.query("COMMIT");
    assert.equal((await retry).rowCount, 0);

    await context(writer, owner, targets.tenant);
    await assertInvitations(writer, paperInvitation.table, [received], []);
    await invite(writer, paperInvitation, targets, owner, first.email);
    await writer.query("ROLLBACK");
  } finally {
    try {
      await Promise.allSettled([writer, requester].filter(Boolean).map((client) => client.query("ROLLBACK")));
      if (committedAccounts.length) {
        await writer.query("BEGIN");
        for (const account of committedAccounts) {
          await context(writer, account);
          await writer.query("DELETE FROM public.users WHERE id = $1", [account.id]);
        }
        await writer.query("COMMIT");
      }
    } finally {
      await Promise.all([writer, requester].filter(Boolean).map((client) => client.end()));
    }
  }
}
