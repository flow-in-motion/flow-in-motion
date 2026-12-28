import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Runs as the runtime role and rolls everything back.
export async function verifyPaperIntegrity(connectRuntime) {
  const client = await connectRuntime();
  const as = (user, tenant = "") => client.query(
    "SELECT set_config('app.current_user_id', $1, true), set_config('app.current_tenant_id', $2, true)",
    [user, tenant],
  );
  async function insert(table, values) {
    const row = { id: randomUUID(), ...values };
    const columns = Object.keys(row);
    await client.query(
      "INSERT INTO public." + table + " (" + columns.join(", ") + ") VALUES (" +
        columns.map((_, index) => "$" + (index + 1)).join(", ") + ")",
      Object.values(row),
    );
    return row.id;
  }
  async function denied(message, text, values) {
    await client.query("SAVEPOINT denied");
    await assert.rejects(client.query(text, values), { code: "42501" }, message);
    await client.query("ROLLBACK TO SAVEPOINT denied");
  }
  async function user(name) {
    const id = randomUUID();
    await as(id);
    await client.query("INSERT INTO public.users (id, email, display_name) VALUES ($1, $2, $3)",
      [id, id + "@example.invalid", name]);
    return id;
  }
  async function workspace(owner) {
    const id = randomUUID();
    await as(owner, id);
    return insert("tenants", { id, owner_user_id: owner, name: "Paper integrity", slug: id });
  }

  try {
    await client.query("BEGIN");
    const owner = await user("Owner");
    const member = await user("Collaborator");
    const tenant_id = await workspace(owner);
    const { rows } = await client.query(
      "SELECT id, value FROM public.\"enum\" WHERE category = 'project_role' AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL");
    const roles = Object.fromEntries(rows.map(({ id, value }) => [value, id]));
    const project = await insert("projects", { tenant_id, user_id: owner, title: "Parent" });
    const second = await insert("projects", { tenant_id, user_id: owner, title: "Second parent" });
    const paper = await insert("modules", { tenant_id, project_id: project, created_by: owner, title: "Shared paper" });
    await insert("module_collaborators", { tenant_id, module_id: paper, user_id: member, role_id: roles.Collaborator });

    await as(member, tenant_id);
    const own = await insert("projects", { tenant_id, user_id: member, title: "Collaborator's project" });
    const move = "UPDATE public.modules SET project_id = $1 WHERE id = $2 RETURNING id";
    await denied("A collaborator cannot move a paper into their project", move, [own, paper]);
    await denied("A collaborator cannot claim a paper",
      "UPDATE public.modules SET created_by = $1, project_id = NULL WHERE id = $2", [member, paper]);
    const edited = await client.query("UPDATE public.modules SET title = 'Edited', project_id = project_id WHERE id = $1", [paper]);
    assert.equal(edited.rowCount, 1, "Collaborators keep editing papers");

    // Making a paper independent gives the collaborator no management rights.
    await client.query("SAVEPOINT independent");
    assert.equal((await client.query("UPDATE public.modules SET project_id = NULL WHERE id = $1", [paper])).rowCount, 1);
    await denied("Independence does not let a collaborator move the paper on", move, [own, paper]);
    await client.query("ROLLBACK TO SAVEPOINT independent");

    await as(owner, tenant_id);
    assert.equal((await client.query(move, [second, paper])).rowCount, 1, "Owners can move their papers");

    await client.query("SELECT set_config('app.current_tenant_id', '', true)");
    const { rowCount } = await client.query(
      "DELETE FROM public.\"enum\" WHERE tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL");
    assert.equal(rowCount, 0, "Global reference values cannot be deleted at runtime");

    // Every history trigger fires while this account and its workspace go away.
    const memberTenant = await workspace(member);
    const memberPaper = await insert("modules", {
      tenant_id: memberTenant, created_by: member, title: "Own paper",
      assigned_to_user_id: member, currently_with_type: "me",
    });
    const submission = { created_by: member, submitted_date: "2027-01-18", journal_name: "Journal", status: "Submitted" };
    await insert("module_submissions", { tenant_id: memberTenant, module_id: memberPaper, ...submission });
    await as(member, tenant_id);
    await insert("module_submissions", { tenant_id, module_id: paper, ...submission });
    await as(owner, tenant_id);
    await client.query("UPDATE public.modules SET assigned_to_user_id = $1, currently_with_type = 'collaborator' WHERE id = $2",
      [member, paper]);
    const history = "SELECT count(*)::int AS total FROM public.research_change_events WHERE tenant_id = $1";
    const before = (await client.query(history, [tenant_id])).rows[0].total;
    assert(before > 0, "Ordinary changes are recorded");

    await as(member);
    await client.query("UPDATE public.users SET status = 'deletion_pending' WHERE id = $1", [member]);
    const removed = await client.query("DELETE FROM public.users WHERE id = $1 RETURNING id", [member]);
    assert.equal(removed.rowCount, 1, "Accounts with papers, submissions and assignments can be deleted");
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");

    await as(owner, tenant_id);
    assert.equal((await client.query("SELECT 1 FROM public.modules WHERE id = $1", [paper])).rowCount, 1);
    assert((await client.query(history, [tenant_id])).rows[0].total >= before, "Existing history survives the deletion");
    console.log("Paper authority, reference data and history during account deletion passed.");
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    await client.end();
  }
}
