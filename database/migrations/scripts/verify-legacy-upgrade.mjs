import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const countedTables = [
  "users", "projects", "modules", "project_collaborators", "fundings", "funding_modules",
  "tasks", "notes", "task_members", "note_members", "task_invitations", "note_invitations",
];
const targetName = (visibility, kind) => visibility + (kind === "task" ? "Task" : "Note");

export async function countRows(admin) {
  const counts = {};
  for (const table of countedTables) {
    const { rows: [row] } = await admin.query("SELECT count(*)::int AS total FROM public." + table);
    counts[table] = row.total;
  }
  return counts;
}

// Rows that the 0112 application could have stored. The administrator client
// seeds them before the upgrade because RLS is not the subject of the setup.
export async function seedLegacyRows(admin) {
  const names = [
    "owner", "member", "invitee", "tenant", "project", "paper", "funding",
    "privateTask", "sharedTask", "privateNote", "sharedNote",
  ];
  const ids = Object.fromEntries(names.map((name) => [name, randomUUID()]));
  const { rows } = await admin.query(`
    SELECT id, value FROM public."enum"
    WHERE category IN ('visibility', 'project_role')
      AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL
  `);
  const options = Object.fromEntries(rows.map((row) => [row.value, row.id]));

  async function insert(table, values) {
    const columns = Object.keys(values);
    const parameters = columns.map((_, index) => "$" + (index + 1));
    await admin.query(
      "INSERT INTO public." + table + " (" + columns.join(", ") + ") VALUES (" + parameters.join(", ") + ")",
      Object.values(values),
    );
  }

  const tenant_id = ids.tenant;
  await insert("users", { id: ids.owner, email: "Legacy.Owner@example.invalid", display_name: "Owner" });
  await insert("users", { id: ids.member, email: "legacy.member@example.invalid", display_name: "Member" });
  await insert("users", { id: ids.invitee, email: "Legacy.Invitee@example.invalid", display_name: "Invitee" });
  await insert("tenants", { id: tenant_id, owner_user_id: ids.owner, name: "Legacy", slug: tenant_id });
  await insert("projects", { id: ids.project, tenant_id, user_id: ids.owner, title: "Legacy project" });
  await insert("modules", {
    id: ids.paper, tenant_id, project_id: ids.project, created_by: ids.owner, title: "Legacy paper",
  });
  await insert("project_collaborators", {
    tenant_id, project_id: ids.project, user_id: ids.owner, role_id: options.Owner,
  });
  await insert("project_collaborators", {
    tenant_id, project_id: ids.project, user_id: ids.member, role_id: options.Collaborator,
  });
  await insert("fundings", { id: ids.funding, tenant_id, owner_user_id: ids.owner, funding_body: "Legacy funding" });
  await insert("funding_modules", { tenant_id, funding_id: ids.funding, module_id: ids.paper });

  const expires_at = new Date(Date.now() + 86_400_000);
  const tokens = {};
  for (const kind of ["task", "note"]) {
    const key = kind + "_id";
    for (const visibility of ["private", "shared"]) {
      const target = targetName(visibility, kind);
      await insert(kind + "s", {
        id: ids[target], tenant_id, created_by: ids.owner, title: target,
        visibility_id: visibility === "shared" ? options.Shared : options.Private,
      });
      // Older releases could leave a member and a live link on a private record.
      await insert(kind + "_members", { tenant_id, [key]: ids[target], user_id: ids.member });
      tokens[target] = randomUUID();
      await insert(kind + "_invitations", {
        [key]: ids[target], invited_by: ids.owner, email: "legacy.INVITEE@example.invalid",
        token: tokens[target], status: "pending", expires_at,
      });
      await insert(kind + "_invitations", {
        [key]: ids[target], invited_by: ids.owner, name: "Name only draft", status: "draft",
      });
    }
  }
  return { ids, options, tokens, counts: await countRows(admin) };
}

export async function verifyLegacyRows(client, { ids, options, tokens }) {
  const as = (user, token = "") => client.query(
    `SELECT set_config('app.current_user_id', $1, true),
            set_config('app.current_tenant_id', $2, true),
            set_config('app.accepting_invitation_token', $3, true)`,
    [user, token ? "" : ids.tenant, token],
  );
  async function visible(table, id) {
    const { rowCount } = await client.query("SELECT 1 FROM public." + table + " WHERE id = $1", [id]);
    return rowCount === 1;
  }
  async function accept(kind, target) {
    await as(ids.invitee, tokens[target]);
    const { rows: [resolved] } = await client.query(
      "SELECT tenant_id FROM public.resolve_invitation_target($1, $2)", [kind, tokens[target]]);
    if (!resolved?.tenant_id) return 0;
    const { rowCount } = await client.query(
      "INSERT INTO public." + kind + "_members (tenant_id, " + kind + "_id, user_id) VALUES ($1, $2, $3) RETURNING id",
      [resolved.tenant_id, ids[target], ids.invitee]);
    return rowCount;
  }

  await client.query("BEGIN");
  try {
    await as(ids.member);
    assert.equal(await visible("projects", ids.project), true, "Project collaborators keep project access");
    assert.equal(await visible("modules", ids.paper), false, "Project collaboration alone grants no paper access");
    assert.equal(await visible("fundings", ids.funding), false, "Nor access to funding linked through that paper");

    for (const kind of ["task", "note"]) {
      const table = kind + "s";
      const privateTarget = targetName("private", kind);
      const sharedTarget = targetName("shared", kind);
      await as(ids.member);
      assert.equal(await visible(table, ids[sharedTarget]), true, "Shared access survives the upgrade");
      assert.equal(await visible(table, ids[privateTarget]), false, "Members of private records stay locked out");
      await as(ids.owner);
      assert.equal(await visible(table, ids[privateTarget]), true);
      assert.equal(await visible(table, ids[sharedTarget]), true);
      assert.equal(await accept(kind, privateTarget), 0, "Outstanding links to private records are inert");
      assert.equal(await accept(kind, sharedTarget), 1, "Outstanding links to shared records keep working");

      // Sharing an old private record must not revive its previous roster.
      await as(ids.owner);
      const { rowCount } = await client.query(
        "UPDATE public." + table + " SET visibility_id = $1 WHERE id = $2", [options.Shared, ids[privateTarget]]);
      assert.equal(rowCount, 1);
      const { rows } = await client.query(
        "SELECT status FROM public." + kind + "_invitations WHERE " + kind + "_id = $1 ORDER BY status",
        [ids[privateTarget]]);
      assert.deepEqual(rows.map(({ status }) => status), ["draft", "revoked"]);
      await as(ids.member);
      assert.equal(await visible(table, ids[privateTarget]), false, "Re-sharing does not restore former members");
    }
  } finally {
    await client.query("ROLLBACK");
  }
}
