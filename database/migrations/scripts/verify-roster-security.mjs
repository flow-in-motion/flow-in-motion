import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Called inside the disposable runtime transaction. Use the same INSERT
// RETURNING and UPDATE RETURNING sequence as the invitation services.
export async function verifyRosterSecurity(client) {
  const query = (sql, values) => client.query(sql, values);
  async function denied(operation, label) {
    await query("SAVEPOINT roster_denial");
    await assert.rejects(operation, { code: "42501" }, label);
    await query("ROLLBACK TO SAVEPOINT roster_denial");
    await query("RELEASE SAVEPOINT roster_denial");
  }

  const owner = randomUUID();
  const recipient = randomUUID();
  const other = randomUUID();
  const tenant = randomUUID();
  const project = randomUUID();
  const paper = randomUUID();
  const email = (user) => user + "@example.invalid";
  const actor = (user, token = "") => query(`
    SELECT set_config('app.current_user_id', $1, true),
           set_config('app.current_tenant_id', $2, true),
           set_config('app.accepting_invitation_token', $3, true)
  `, [user, user === owner ? tenant : "", token]);

  for (const id of [owner, recipient, other]) {
    await actor(id);
    await query("INSERT INTO public.users (id, email, display_name) VALUES ($1, $2, 'Synthetic member')",
      [id, email(id)]);
  }
  await actor(owner);
  const { rows: options } = await query(`
    SELECT id, value FROM public."enum" WHERE category IN ('visibility', 'project_role')
      AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL
  `);
  const ids = Object.fromEntries(options.map((row) => [row.value, row.id]));
  await query("INSERT INTO public.tenants (id, owner_user_id, name, slug) VALUES ($1, $2, 'Roster', $3)",
    [tenant, owner, tenant]);
  await query("INSERT INTO public.projects (id, tenant_id, user_id, title) VALUES ($1, $2, $3, 'Roster')",
    [project, tenant, owner]);
  await query("INSERT INTO public.modules (id, tenant_id, project_id, created_by, title) VALUES ($1, $2, $3, $4, 'Paper')",
    [paper, tenant, project, owner]);

  for (const [kind, roster, target] of [
    ["project", "project_collaborators", project],
    ["module", "module_collaborators", paper],
    ["task", "task_members", randomUUID()],
    ["note", "note_members", randomUUID()],
  ]) {
    await actor(owner);
    const roles = kind === "project" || kind === "module";
    const key = kind + "_id";
    const invites = "public." + kind + "_invitations";
    if (!roles) {
      await query(`INSERT INTO public.${kind}s (id, tenant_id, created_by, title, visibility_id, module_id)
          VALUES ($1, $2, $3, 'Shared', $4, $5)`, [target, tenant, owner, ids.Shared, paper]);
    }

    const parentsActive = async () => (await query(
      `SELECT public.${kind}_parents_active($1) AS active`, [target])).rows[0].active;
    if (!roles) assert.equal(await parentsActive(), true, kind + " owner sees active parents");

    const add = (member, role = ids.Collaborator, workspace = tenant) => query(`
      INSERT INTO public.${roster} (tenant_id, ${key}, user_id${roles ? ", role_id" : ""})
      VALUES ($1, $2, $3${roles ? ", $4" : ""}) RETURNING id
    `, [workspace, target, member, ...(roles ? [role] : [])]);
    const remove = (member) => query(`DELETE FROM public.${roster} WHERE ${key} = $1 AND user_id = $2 RETURNING id`,
      [target, member]);
    const rosterSize = async () => (await query(`SELECT id FROM public.${roster} WHERE ${key} = $1`, [target])).rowCount;
    const issue = (token, user = recipient, sender = owner, lifetime = "1 hour") => query(`
      INSERT INTO ${invites} (${key}, invited_by, email, token, status, expires_at${roles ? ", role" : ""})
      VALUES ($1, $2, $3, $4, 'pending', clock_timestamp() + $5::interval${roles ? ", 'Collaborator'" : ""})
      RETURNING id
    `, [target, sender, email(user).toUpperCase(), token, lifetime]);
    const accept = (id) => query(`UPDATE ${invites} SET status = 'accepted', updated_at = now() WHERE id = $1 RETURNING id`, [id]);
    const setVisibility = (value) => query(`UPDATE public.${kind}s SET visibility_id = $1 WHERE id = $2`, [value, target]);
    const updateRole = () => query("UPDATE public.project_collaborators SET role_id = $1 WHERE project_id = $2 AND user_id = $3",
      [ids.Lead, project, recipient]);

    assert.equal((await add(owner, ids.Owner)).rowCount, 1);
    assert.equal((await add(other)).rowCount, 1);
    assert.equal(await rosterSize(), 2);
    assert.equal((await remove(other)).rowCount, 1);
    const draft = await query(`INSERT INTO ${invites} (${key}, invited_by${roles ? ", role" : ""})
      VALUES ($1, $2${roles ? ", 'Collaborator'" : ""}) RETURNING id`, [target, owner]);
    assert.equal(draft.rowCount, 1, "Optional-email drafts remain valid");
    const expired = randomUUID();
    const token = randomUUID();
    await issue(expired, recipient, owner, "-1 minute");
    const { rows: [invite] } = await query(`UPDATE ${invites} SET email = $1, token = $2, status = 'pending',
      expires_at = now() + interval '1 hour' WHERE id = $3 RETURNING id`,
      [email(recipient).toUpperCase(), token, draft.rows[0].id]);
    assert(invite, kind + " manager can send an invitation");
    await actor(other, token);
    assert.equal(await rosterSize(), 0, kind + " outsider");
    if (!roles) assert.equal(await parentsActive(), false, kind + " outsider cannot probe parent status");
    await denied(() => add(other), kind + " wrong recipient");
    await denied(() => issue(randomUUID(), other, other), kind + " only managers issue");
    await actor(recipient, expired);
    await denied(() => add(recipient), kind + " expired token even with another active invitation");
    await actor(recipient);
    await denied(() => add(recipient), kind + " no acceptance context");
    await actor(recipient, token);
    await query("SAVEPOINT pending_user");
    await query("UPDATE public.users SET status = 'deletion_pending' WHERE id = $1", [recipient]);
    await denied(() => add(recipient), kind + " pending account");
    await query("ROLLBACK TO SAVEPOINT pending_user");
    await query("RELEASE SAVEPOINT pending_user");
    await denied(() => add(other), kind + " cannot accept on behalf of another user");
    await denied(() => add(recipient, ids.Collaborator, randomUUID()), kind + " wrong tenant");
    if (roles) await denied(() => add(recipient, ids.Owner), kind + " wrong role");
    await denied(() => accept(invite.id), kind + " acceptance requires membership");

    await actor(owner);
    await query("UPDATE public.projects SET archived_at = now() WHERE id = $1", [project]);
    if (!roles) assert.equal(await parentsActive(), false, kind + " owner sees archived ancestor");
    await actor(recipient, token);
    await denied(() => add(recipient), kind + " archived ancestor");
    await actor(owner);
    await query("UPDATE public.projects SET archived_at = NULL WHERE id = $1", [project]);
    await actor(recipient, token);
    assert.equal((await add(recipient)).rowCount, 1);
    await denied(() => query(`UPDATE ${invites} SET status = 'accepted', name = 'Changed' WHERE id = $1`, [invite.id]),
      kind + " recipient cannot edit invitation contents");
    await actor(recipient, expired);
    await denied(() => accept(invite.id), kind + " wrong token when acknowledging");
    await actor(recipient, token);
    assert.equal((await accept(invite.id)).rowCount, 1);
    if (!roles) assert.equal(await parentsActive(), true, kind + " invitee sees active parents");
    assert.equal(await rosterSize(), 2, kind + " member can read roster");
    assert.equal((await remove(owner)).rowCount, 0, kind + " member cannot remove owner");
    assert.equal((await remove(recipient)).rowCount, 0, kind + " member cannot manage roster");
    if (kind === "project") {
      assert.equal((await updateRole()).rowCount, 0);
      await denied(() => query("UPDATE public.projects SET user_id = $1 WHERE id = $2", [recipient, project]),
        "Project owner remains authoritative");
    }
    if (!roles) {
      assert.equal((await query(`UPDATE public.${kind}s SET title = 'Shared edit' WHERE id = $1`, [target])).rowCount, 1);
      await denied(() => setVisibility(ids.Private), kind + " members cannot change visibility");
      await denied(() => query(`UPDATE public.${kind}s SET created_by = $1 WHERE id = $2`, [recipient, target]),
        kind + " creator remains authoritative");
    }
    await actor(owner);
    if (kind === "project") {
      assert.equal((await updateRole()).rowCount, 1);
      assert.equal((await remove(owner)).rowCount, 0);
    }
    assert.equal((await remove(recipient)).rowCount, 1);
    await actor(recipient, token);
    if (!roles) assert.equal(await parentsActive(), false, kind + " former member loses parent status");
    await denied(() => add(recipient), kind + " no replay after removal");

    if (!roles) {
      await actor(owner);
      const stale = randomUUID();
      await issue(stale);
      await add(other);
      await setVisibility(ids.Private);
      assert.equal(await rosterSize(), 0, kind + " transition removes members");
      await denied(() => add(other), kind + " private resource");
      await denied(() => issue(randomUUID()), kind + " no pending invitations while private");
      await actor(recipient, stale);
      await denied(() => add(recipient), kind + " stale invitation");
      await actor(owner);
      await setVisibility(ids.Shared);
      await actor(other);
      assert.equal(await rosterSize(), 0, kind + " re-sharing does not restore former members");
      await actor(recipient, stale);
      await denied(() => add(recipient), kind + " re-sharing does not reactivate old invitations");
    }
  }
  await actor("");
  console.log("Verified roster management and invitation acceptance across projects, papers, tasks and notes.");
}
