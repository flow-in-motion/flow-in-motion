import { fixtureEmail, fixtureRoles } from './target.mjs';

export const STAGING_FIXTURE_SLUG = 'codex-staging-auth-fixtures';
export const STAGING_FIXTURE_PROJECT_TITLE = '[Staging fixture] RLS visibility check';
export const STAGING_FIXTURE_TENANT_ID = 'f2a01234-6a00-4de5-b233-000000000001';
export const STAGING_FIXTURE_PROJECT_ID = 'f2a01234-6a00-4de5-b233-000000000002';
export const STAGING_FIXTURE_TASK_ID = 'f2a01234-6a00-4de5-b233-000000000003';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function resetStagingFixtures({ client, authUsers }) {
  const authIds = new Set();
  for (const role of fixtureRoles) {
    const user = authUsers?.[role];
    if (!uuid.test(user?.id) || user.email !== fixtureEmail(role)) {
      throw new Error(`Expected the staging Auth UUID and reserved synthetic address for ${role}`);
    }
    authIds.add(user.id.toLowerCase());
  }
  if (authIds.size !== fixtureRoles.length) throw new Error('Fixture Auth users must be distinct');

  const tenantId = STAGING_FIXTURE_TENANT_ID;
  const projectId = STAGING_FIXTURE_PROJECT_ID;
  const taskId = STAGING_FIXTURE_TASK_ID;
  await client.query('BEGIN');
  try {
    await client.query('SET LOCAL search_path = public, pg_temp');
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [STAGING_FIXTURE_SLUG]);

    const internalUsers = {};
    for (const role of fixtureRoles) {
      const { email, id } = authUsers[role];
      const name = `Staging Fixture ${role[0].toUpperCase()}${role.slice(1)}`;
      const { rows } = await client.query(
        `INSERT INTO users (email, display_name, full_name, external_auth_id, status)
         VALUES ($1, $2, $2, $3, 'active')
         ON CONFLICT (external_auth_id) DO UPDATE
           SET display_name = EXCLUDED.display_name, full_name = EXCLUDED.full_name,
               status = 'active', updated_at = now()
           WHERE users.email = EXCLUDED.email AND users.status = 'active'
         RETURNING id`,
        [email, name, id],
      );
      if (rows.length !== 1) throw new Error(`Unexpected application account for the ${role} fixture`);
      internalUsers[role] = rows[0].id;
    }

    // A conflicting slug, ID, or owner fails the insert and rolls back the whole reset.
    await client.query('DELETE FROM tenants WHERE id = $1 AND slug = $2 AND owner_user_id = $3',
      [tenantId, STAGING_FIXTURE_SLUG, internalUsers.owner]);
    await client.query(
      `INSERT INTO tenants (id, name, slug, status, owner_user_id)
       VALUES ($1, 'Staging Auth Fixture Workspace', $2, 'active', $3)`,
      [tenantId, STAGING_FIXTURE_SLUG, internalUsers.owner],
    );
    await client.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, status, invited_at, joined_at)
       VALUES ($1, $2, 'owner', 'active', now(), now()), ($1, $3, 'limited_member', 'active', now(), now())`,
      [tenantId, internalUsers.owner, internalUsers.member],
    );
    await client.query(
      `INSERT INTO workspace_contexts (user_id, tenant_id, updated_at)
       VALUES ($1, $3, now()), ($2, $3, now()) ON CONFLICT (user_id) DO NOTHING`,
      [internalUsers.owner, internalUsers.member, tenantId],
    );
    await client.query(
      `INSERT INTO projects (id, user_id, tenant_id, title, description)
       VALUES ($1, $2, $3, $4, 'Synthetic row used by staging authentication and RLS smoke checks.')`,
      [projectId, internalUsers.owner, tenantId, STAGING_FIXTURE_PROJECT_TITLE],
    );
    await client.query(
      `INSERT INTO project_collaborators (user_id, tenant_id, project_id, role_id)
       VALUES ($1, $2, $3, (SELECT id FROM "enum" WHERE category = 'project_role' AND value = 'Owner'
         AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL))`,
      [internalUsers.owner, tenantId, projectId],
    );
    await client.query(
      `INSERT INTO tasks (id, created_by, tenant_id, project_id, title, visibility_id)
       VALUES ($1, $2, $3, $4, '[Staging fixture] Owner task',
               (SELECT id FROM "enum" WHERE category = 'visibility' AND value = 'Private'
                 AND tenant_id IS NULL AND project_id IS NULL AND module_id IS NULL))`,
      [taskId, internalUsers.owner, tenantId, projectId],
    );
    await client.query('COMMIT');
    return { tenantId, projectId, taskId, internalUsers };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
