import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// Called inside the disposable runtime transaction after all migrations apply.
export async function verifyFundingSecurity(client) {
  const query = (sql, values) => client.query(sql, values);
  const ids = Object.fromEntries(
    [
      "tenant",
      "owner",
      "projectOwner",
      "projectMember",
      "paperMember",
      "standaloneCreator",
      "outsider",
      "project",
      "otherProject",
      "archivedProject",
      "directProjectPaper",
      "sharedPaper",
      "standalonePaper",
      "archivedPaper",
      "archivedProjectPaper",
      "fundingOwner",
      "fundingProject",
      "fundingPaperOnly",
      "fundingSharedPaper",
      "fundingStandalone",
      "fundingArchivedPaper",
      "fundingArchivedProject",
    ].map((name) => [name, randomUUID()]),
  );
  const email = (userId) => `${userId}@example.invalid`;
  const context = (userId, tenantId = ids.tenant) =>
    query(
      `SELECT set_config('app.current_user_id', $1, true),
              set_config('app.current_tenant_id', $2, true)`,
      [userId, tenantId],
    );

  for (const userId of [
    ids.owner,
    ids.projectOwner,
    ids.projectMember,
    ids.paperMember,
    ids.standaloneCreator,
    ids.outsider,
  ]) {
    await context(userId, "");
    await query(
      `INSERT INTO public.users (id, email, display_name)
       VALUES ($1, $2, 'Synthetic funding member')`,
      [userId, email(userId)],
    );
  }

  await context(ids.owner);
  await query(
    `INSERT INTO public.tenants (id, owner_user_id, name, slug)
     VALUES ($1, $2, 'Funding security fixture', $3)`,
    [ids.tenant, ids.owner, ids.tenant],
  );

  await context(ids.projectOwner);
  await query(
    `INSERT INTO public.projects (id, tenant_id, user_id, title)
     VALUES ($1, $2, $3, 'Funding project')`,
    [ids.project, ids.tenant, ids.projectOwner],
  );
  const { rows: roles } = await query(`
    SELECT id, value
    FROM public.enum
    WHERE category = 'project_role'
      AND tenant_id IS NULL
      AND project_id IS NULL
      AND module_id IS NULL
  `);
  const roleIds = Object.fromEntries(roles.map((row) => [row.value, row.id]));
  assert(roleIds.Owner && roleIds.Collaborator, "Project role references must exist");
  await query(
    `INSERT INTO public.project_collaborators
       (tenant_id, project_id, user_id, role_id)
     VALUES ($1, $2, $3, $4)`,
    [ids.tenant, ids.project, ids.projectMember, roleIds.Collaborator],
  );
  await query(
    `INSERT INTO public.modules
       (id, tenant_id, project_id, created_by, title)
     VALUES ($1, $2, $3, $4, 'Project paper')`,
    [ids.directProjectPaper, ids.tenant, ids.project, ids.projectOwner],
  );
  await query(
    `INSERT INTO public.module_collaborators
       (tenant_id, project_id, module_id, user_id, role_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [ids.tenant, ids.project, ids.directProjectPaper, ids.paperMember, roleIds.Collaborator],
  );

  await context(ids.outsider);
  await query(
    `INSERT INTO public.projects (id, tenant_id, user_id, title)
     VALUES ($1, $2, $3, 'Other project')`,
    [ids.otherProject, ids.tenant, ids.outsider],
  );
  await query(
    `INSERT INTO public.modules
       (id, tenant_id, project_id, created_by, title)
     VALUES ($1, $2, $3, $4, 'Directly shared paper')`,
    [ids.sharedPaper, ids.tenant, ids.otherProject, ids.outsider],
  );
  await query(
    `INSERT INTO public.module_collaborators
       (tenant_id, project_id, module_id, user_id, role_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [ids.tenant, ids.otherProject, ids.sharedPaper, ids.paperMember, roleIds.Collaborator],
  );

  await context(ids.standaloneCreator);
  await query(
    `INSERT INTO public.modules
       (id, tenant_id, project_id, created_by, title)
     VALUES ($1, $2, NULL, $3, 'Standalone paper')`,
    [ids.standalonePaper, ids.tenant, ids.standaloneCreator],
  );

  await context(ids.projectOwner);
  await query(
    `INSERT INTO public.projects (id, tenant_id, user_id, title)
     VALUES ($1, $2, $3, 'Archive fixture project')`,
    [ids.archivedProject, ids.tenant, ids.projectOwner],
  );
  await query(
    `INSERT INTO public.modules
       (id, tenant_id, project_id, created_by, title)
     VALUES ($1, $2, $3, $4, 'Archived paper'),
            ($5, $2, $6, $4, 'Paper in archived project')`,
    [
      ids.archivedPaper,
      ids.tenant,
      ids.project,
      ids.projectOwner,
      ids.archivedProjectPaper,
      ids.archivedProject,
    ],
  );
  await query(
    `INSERT INTO public.module_collaborators
       (tenant_id, project_id, module_id, user_id, role_id)
     VALUES ($1, $2, $3, $4, $5), ($1, $6, $7, $4, $5)`,
    [
      ids.tenant,
      ids.project,
      ids.archivedPaper,
      ids.paperMember,
      roleIds.Collaborator,
      ids.archivedProject,
      ids.archivedProjectPaper,
    ],
  );

  // The project owner creates and links these records while all papers are
  // accessible. Removing their direct membership below simulates revoked access.
  await context(ids.outsider);
  await query(
    `INSERT INTO public.module_collaborators
       (tenant_id, project_id, module_id, user_id, role_id)
     VALUES ($1, $2, $3, $4, $5)`,
    [ids.tenant, ids.otherProject, ids.sharedPaper, ids.projectOwner, roleIds.Collaborator],
  );

  await context(ids.projectOwner);
  await query(
    `INSERT INTO public.fundings
       (id, tenant_id, owner_user_id, funding_body)
     VALUES ($1, $2, $3, 'Project funding'),
            ($4, $2, $3, 'Archived paper funding'),
            ($5, $2, $3, 'Archived project funding')`,
    [
      ids.fundingProject,
      ids.tenant,
      ids.projectOwner,
      ids.fundingArchivedPaper,
      ids.fundingArchivedProject,
    ],
  );
  await query(
    `INSERT INTO public.funding_projects (tenant_id, funding_id, project_id)
     VALUES ($1, $2, $3)`,
    [ids.tenant, ids.fundingProject, ids.project],
  );
  await query(
    `INSERT INTO public.funding_modules (tenant_id, funding_id, module_id)
     VALUES ($1, $2, $3), ($1, $2, $4), ($1, $5, $6), ($1, $7, $8)`,
    [
      ids.tenant,
      ids.fundingProject,
      ids.directProjectPaper,
      ids.sharedPaper,
      ids.fundingArchivedPaper,
      ids.archivedPaper,
      ids.fundingArchivedProject,
      ids.archivedProjectPaper,
    ],
  );

  await context(ids.paperMember);
  await query(
    `INSERT INTO public.fundings (id, tenant_id, owner_user_id, funding_body)
     VALUES ($1, $2, $3, 'Paper only funding')`,
    [ids.fundingPaperOnly, ids.tenant, ids.paperMember],
  );
  await query(
    `INSERT INTO public.funding_modules (tenant_id, funding_id, module_id)
     VALUES ($1, $2, $3)`,
    [ids.tenant, ids.fundingPaperOnly, ids.directProjectPaper],
  );

  await context(ids.outsider);
  await query(
    `INSERT INTO public.fundings (id, tenant_id, owner_user_id, funding_body)
     VALUES ($1, $2, $3, 'Shared paper funding')`,
    [ids.fundingSharedPaper, ids.tenant, ids.outsider],
  );
  await query(
    `INSERT INTO public.funding_modules (tenant_id, funding_id, module_id)
     VALUES ($1, $2, $3)`,
    [ids.tenant, ids.fundingSharedPaper, ids.sharedPaper],
  );

  await context(ids.standaloneCreator);
  await query(
    `INSERT INTO public.fundings (id, tenant_id, owner_user_id, funding_body)
     VALUES ($1, $2, $3, 'Standalone funding')`,
    [ids.fundingStandalone, ids.tenant, ids.standaloneCreator],
  );
  await query(
    `INSERT INTO public.funding_modules (tenant_id, funding_id, module_id)
     VALUES ($1, $2, $3)`,
    [ids.tenant, ids.fundingStandalone, ids.standalonePaper],
  );

  await context(ids.outsider);
  // RLS filters unauthorized rows silently, so confirm every fixture change.
  assert.equal((await query(
    `DELETE FROM public.module_collaborators
     WHERE module_id = $1 AND user_id = $2`,
    [ids.sharedPaper, ids.projectOwner],
  )).rowCount, 1);
  await context(ids.projectOwner);
  assert.equal((await query(
    `UPDATE public.modules SET archived_at = now() WHERE id = $1`,
    [ids.archivedPaper],
  )).rowCount, 1);
  assert.equal((await query(
    `UPDATE public.projects SET archived_at = now() WHERE id = $1`,
    [ids.archivedProject],
  )).rowCount, 1);

  await context(ids.owner);
  await query(
    `INSERT INTO public.fundings (id, tenant_id, owner_user_id, funding_body)
     VALUES ($1, $2, $3, 'Owned funding')`,
    [ids.fundingOwner, ids.tenant, ids.owner],
  );

  async function canAccess(fundingId, userId) {
    const { rows: [result] } = await query(
      `SELECT public.can_access_funding($1, $2) AS allowed`,
      [fundingId, userId],
    );
    return result.allowed;
  }

  async function fundingVisible(fundingId, userId) {
    await context(userId);
    const { rowCount } = await query(
      `SELECT id FROM public.fundings WHERE id = $1`,
      [fundingId],
    );
    return rowCount === 1;
  }

  await context(ids.owner);
  assert.equal(await canAccess(ids.fundingOwner, ids.owner), true);
  assert.equal(await fundingVisible(ids.fundingOwner, ids.owner), true);

  await context(ids.projectMember);
  assert.equal(await canAccess(ids.fundingProject, ids.projectMember), true,
    "Direct project collaborator access is preserved");
  assert.equal(await fundingVisible(ids.fundingProject, ids.projectMember), true);
  assert.equal(await canAccess(ids.fundingPaperOnly, ids.projectMember), false,
    "Project collaborators do not inherit access through a linked paper");
  assert.equal(await fundingVisible(ids.fundingPaperOnly, ids.projectMember), false);
  const hiddenLinks = await query(
    `SELECT module_id FROM public.funding_modules WHERE funding_id = $1`,
    [ids.fundingProject],
  );
  assert.equal(hiddenLinks.rowCount, 0,
    "Project access does not expose inaccessible paper-link metadata");

  await context(ids.projectOwner);
  assert.equal(await canAccess(ids.fundingPaperOnly, ids.projectOwner), true,
    "Parent project owners retain paper access");
  assert.equal(await canAccess(ids.fundingArchivedPaper, ids.paperMember), false,
    "Archived papers grant no funding access");
  assert.equal(await canAccess(ids.fundingArchivedProject, ids.paperMember), false,
    "Papers in archived projects grant no funding access");

  await context(ids.paperMember);
  assert.equal(await canAccess(ids.fundingSharedPaper, ids.paperMember), true,
    "Direct paper membership grants funding access");
  assert.equal(await fundingVisible(ids.fundingSharedPaper, ids.paperMember), true);

  await context(ids.standaloneCreator);
  assert.equal(await canAccess(ids.fundingStandalone, ids.standaloneCreator), true,
    "Standalone paper creators retain funding access");
  assert.equal(await fundingVisible(ids.fundingStandalone, ids.standaloneCreator), true);

  for (const [fundingId, userId] of [
    [ids.fundingPaperOnly, ids.outsider],
    [ids.fundingStandalone, ids.outsider],
    [ids.fundingProject, ids.owner],
    [ids.fundingStandalone, ids.owner],
  ]) {
    assert.equal(await canAccess(fundingId, userId), false, "Unrelated users gain no funding access");
    assert.equal(await fundingVisible(fundingId, userId), false);
  }
  await context(ids.projectOwner);
  assert.equal(await canAccess(ids.fundingSharedPaper, ids.projectOwner), false,
    "Removed paper members lose funding access");
  await context(ids.owner);
  assert.equal(await canAccess(ids.fundingSharedPaper, ids.owner), false);
  assert.equal(await fundingVisible(ids.fundingSharedPaper, ids.owner), false);
}
