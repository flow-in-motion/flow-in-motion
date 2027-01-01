import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { join } from 'node:path';
import {
  type INestApplication,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { ExportCollections } from '../src/modules/data-export/data-export.types';
import { registerNoteInvitationTests } from './note-invitation-access';
import { registerSharedListTests } from './shared-lists';

/**
 * Runs the complete API as the least-privileged runtime login on a freshly
 * migrated database. Supply FLOW_E2E_ADMIN_URL for a disposable loopback
 * PostgreSQL cluster. Supabase Auth is stubbed and every record is synthetic.
 */
const adminUrl = process.env.FLOW_E2E_ADMIN_URL;
const describeWithPostgres = adminUrl ? describe : describe.skip;

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const mockSigningKey = publicKey;
jest.mock('jwks-rsa', () => ({
  passportJwtSecret:
    () =>
    (
      _request: unknown,
      _token: string,
      done: (error: Error | null, secret?: string) => void,
    ) =>
      done(null, mockSigningKey),
}));

const supabaseUrl = 'https://synthetic-project.supabase.co';
const applicationRoles = [
  'research_tracker_migration',
  'research_tracker_app',
  'anon',
  'authenticated',
  'service_role',
];

interface Person {
  sub: string;
  email: string;
  name: string;
  id: string;
}
type Json = Record<string, any>;

describeWithPostgres('trial workflows on PostgreSQL', () => {
  jest.setTimeout(120_000);

  const database = `flow_e2e_${randomUUID().replace(/-/g, '')}`;
  const removedIdentities = new Set<string>();
  const auth = {
    assertUserExists: jest.fn((sub: string) =>
      removedIdentities.has(sub)
        ? Promise.reject(new UnauthorizedException())
        : Promise.resolve(),
    ),
    deleteUser: jest.fn((sub: string) => {
      removedIdentities.add(sub);
      return Promise.resolve();
    }),
  };
  let app: INestApplication<App>;
  let admin: Client;
  let data: Client;
  let finishPendingDeletion: (id: string) => Promise<void>;
  let createdDatabase = false;

  let tenant = '';
  let project = '';
  let paper = '';
  let standalone = '';
  let owner: Person;
  let member: Person;
  let outsider: Person;

  function token(person: Pick<Person, 'sub' | 'email' | 'name'>, amr?: Json[]) {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: Json) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const input = `${encode({ alg: 'RS256', kid: 'e2e', typ: 'JWT' })}.${encode(
      {
        sub: person.sub,
        email: person.email,
        user_metadata: { full_name: person.name },
        iss: `${supabaseUrl}/auth/v1`,
        aud: 'authenticated',
        iat: now,
        exp: now + 600,
        amr,
      },
    )}`;
    return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
  }

  async function call(
    person: Person | null,
    method: 'get' | 'post' | 'patch' | 'put' | 'delete',
    path: string,
    expected: number,
    body?: Json,
  ): Promise<any> {
    const pending = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (person) void pending.set('Authorization', `Bearer ${token(person)}`);
    const response = await (body ? pending.send(body) : pending);
    if (response.status !== expected) {
      throw new Error(
        `${method.toUpperCase()} ${path} returned ${response.status}, expected ${expected}: ${response.text}`,
      );
    }
    return response.body;
  }

  async function register(name: string): Promise<Person> {
    const person = {
      sub: randomUUID(),
      email: `${name.toLowerCase()}.${randomUUID().slice(0, 8)}@example.invalid`,
      name,
    };
    const profile = await call({ ...person, id: '' }, 'get', '/me', 200);
    return { ...person, id: profile.id };
  }

  async function invite(
    scope: string,
    email: string,
  ): Promise<{ id: string; token: string }> {
    const base = `/tenant/${tenant}/${scope}/invitations`;
    const draft = await call(owner, 'post', base, 201, { email });
    expect(draft).not.toHaveProperty('token');
    const sent = await call(owner, 'post', `${base}/${draft.id}/send`, 201);
    return { id: draft.id, token: sent.acceptanceToken };
  }

  const createTask = (values: Json) =>
    call(owner, 'post', `/tenant/${tenant}/tasks`, 201, values);
  const createNote = (values: Json) =>
    call(owner, 'post', `/tenant/${tenant}/notes`, 201, values);

  async function createOtherUserTask(
    creator: Person,
    parent: { projectId?: string; moduleId?: string; shared?: boolean },
  ) {
    const { rows } = await data.query<{ id: string }>(
      `INSERT INTO tasks (tenant_id, created_by, title, project_id, module_id, visibility_id)
       SELECT $1, $2, 'Created by another user', $3, $4, id FROM "enum"
       WHERE category = 'visibility' AND value = $5 RETURNING id`,
      [
        tenant,
        creator.id,
        parent.projectId ?? null,
        parent.moduleId ?? null,
        parent.shared ? 'Shared' : 'Private',
      ],
    );
    const task = rows[0];
    if (!task) throw new Error('Could not create a second creator’s task');
    return task.id;
  }

  beforeAll(async () => {
    const url = new URL(adminUrl!);
    if (url.hostname !== '127.0.0.1' || url.pathname !== '/postgres') {
      throw new Error('FLOW_E2E_ADMIN_URL must target a loopback cluster');
    }
    const connection = {
      host: url.hostname,
      port: Number(url.port),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
    admin = new Client({ ...connection, database: 'postgres' });
    await admin.connect();
    const { rowCount } = await admin.query(
      'SELECT 1 FROM pg_roles WHERE rolname = ANY($1::text[])',
      [applicationRoles],
    );
    if (rowCount) throw new Error('Use a cluster without application roles');
    await admin.query(`CREATE DATABASE ${database} TEMPLATE template0`);
    createdDatabase = true;

    const settings: Record<string, string> = {
      POSTGRES_DB: database,
      POSTGRES_HOST: connection.host,
      POSTGRES_PORT: String(connection.port),
      POSTGRES_SSL_MODE: 'disable',
      POSTGRES_BOOTSTRAP_HOST: connection.host,
      POSTGRES_BOOTSTRAP_PORT: String(connection.port),
      POSTGRES_BOOTSTRAP_USER: connection.user,
      POSTGRES_BOOTSTRAP_PASSWORD: connection.password,
      POSTGRES_BOOTSTRAP_SSL_MODE: 'disable',
      POSTGRES_MIGRATION_USER: 'research_tracker_migration',
      POSTGRES_MIGRATION_PASSWORD: randomUUID(),
      POSTGRES_RUNTIME_USER: 'research_tracker_app',
      POSTGRES_RUNTIME_PASSWORD: randomUUID(),
    };
    const scripts = join(__dirname, '../../../database/migrations/scripts');
    for (const [script, mode] of [
      ['bootstrap-roles.mjs', '--local'],
      ['run-migrations.mjs', 'apply'],
    ] as const) {
      execFileSync(process.execPath, [join(scripts, script), mode], {
        env: { ...process.env, ...settings },
        stdio: 'pipe',
      });
    }

    Object.assign(process.env, {
      POSTGRES_DB: database,
      POSTGRES_HOST: settings.POSTGRES_HOST,
      POSTGRES_PORT: settings.POSTGRES_PORT,
      POSTGRES_SSL_MODE: 'disable',
      POSTGRES_RUNTIME_USER: settings.POSTGRES_RUNTIME_USER,
      POSTGRES_RUNTIME_PASSWORD: settings.POSTGRES_RUNTIME_PASSWORD,
      SUPABASE_URL: supabaseUrl,
      APP_URL: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      NODE_ENV: 'test',
    });
    // Configuration is read while these modules load.
    const { AppModule } = await import('../src/app.module');
    const { SupabaseAdminService } =
      await import('../src/modules/auth/supabase-admin.service');
    const { AccountDeletionService } =
      await import('../src/modules/users/account-deletion.service');
    const { ValidationPipe } = await import('@nestjs/common');
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SupabaseAdminService)
      .useValue(auth)
      .compile();
    app = fixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    await app.init();
    const deletion = fixture.get(AccountDeletionService, { strict: false });
    finishPendingDeletion = (id) => deletion.finishPendingDeletion(id);
    data = new Client({ ...connection, database });
    await data.connect();

    owner = await register('Owner');
    member = await register('Member');
    outsider = await register('Outsider');
    tenant = (
      await call(owner, 'post', '/workspaces', 201, { name: 'Trial workspace' })
    ).id;
    project = (
      await call(owner, 'post', `/tenant/${tenant}/projects`, 201, {
        title: 'Shared project',
      })
    ).id;
    paper = (
      await call(owner, 'post', `/tenant/${tenant}/modules`, 201, {
        shortTitle: 'Project paper',
        projectId: project,
      })
    ).id;
    standalone = (
      await call(owner, 'post', `/tenant/${tenant}/modules`, 201, {
        shortTitle: 'Standalone paper',
      })
    ).id;
  });

  afterAll(async () => {
    await app?.close();
    await data?.end();
    if (createdDatabase) {
      await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
      await admin.query(`DROP ROLE IF EXISTS ${applicationRoles.join(', ')}`);
    }
    await admin?.end();
  });

  it('keeps an unrelated account out of the workspace and its records', async () => {
    for (const path of [
      `/tenant/${tenant}/projects`,
      `/tenant/${tenant}/modules`,
      `/tenant/${tenant}/fundings`,
      `/tenant/${tenant}/calendar-events/milestones`,
    ]) {
      await call(outsider, 'get', path, 403);
      await call(null, 'get', path, 401);
    }
    await call(outsider, 'get', `/me/projects/${project}`, 404);
    await call(outsider, 'get', `/me/modules/${paper}`, 404);
  });

  it.each(['project', 'module', 'task', 'note'] as const)(
    'accepts a %s invitation once, for its recipient only',
    async (kind) => {
      const id =
        kind === 'project'
          ? project
          : kind === 'module'
            ? standalone
            : (
                await (kind === 'task' ? createTask : createNote)({
                  title: `Shared ${kind}`,
                  visibility: 'Shared',
                })
              ).id;
      const scope = `${kind}s/${id}`;
      const mine = `/me/${scope}`;
      const invitation = await invite(scope, member.email.toUpperCase());

      const preview = await call(
        null,
        'get',
        `/invitations/${invitation.token}`,
        200,
      );
      expect(preview.type).toBe(kind);
      expect(preview).not.toHaveProperty('token');
      expect(JSON.stringify(preview)).not.toContain(tenant);

      const accept = `/invitations/${invitation.token}/accept`;
      await call(null, 'post', accept, 401);
      await call(outsider, 'post', accept, 403);
      await call(member, 'get', mine, 404);

      const responses = await Promise.all(
        [1, 2, 3].map(() =>
          request(app.getHttpServer())
            .post(`/api/v1${accept}`)
            .set('Authorization', `Bearer ${token(member)}`),
        ),
      );
      const statuses = responses.map(({ status }) => status).sort();
      expect(statuses[0]).toBe(201);
      expect(statuses.slice(1).every((s) => [409, 410].includes(s))).toBe(true);

      const revoke = `/tenant/${tenant}/${scope}/invitations`;
      await call(owner, 'delete', `${revoke}/${invitation.id}`, 404);
      await call(member, 'get', mine, 200);
      await call(outsider, 'get', mine, 404);
      const { rows } = await data.query(
        `SELECT status FROM ${kind}_invitations WHERE id = $1`,
        [invitation.id],
      );
      expect(rows).toEqual([{ status: 'accepted' }]);

      const pending = await invite(scope, outsider.email);
      await call(owner, 'delete', `${revoke}/${pending.id}`, 200);
      await call(outsider, 'post', `/invitations/${pending.token}/accept`, 404);
    },
  );

  it('opens a directly shared paper without opening its private project', async () => {
    const invitee = await register('PaperInvitee');
    const parent = (
      await call(owner, 'post', `/tenant/${tenant}/projects`, 201, {
        title: 'Private paper parent',
      })
    ).id;
    const shared = (
      await call(owner, 'post', `/tenant/${tenant}/modules`, 201, {
        shortTitle: 'Directly shared paper',
        projectId: parent,
      })
    ).id;
    const sibling = (
      await call(owner, 'post', `/tenant/${tenant}/modules`, 201, {
        shortTitle: 'Private sibling',
        projectId: parent,
      })
    ).id;
    const invitation = await invite(`modules/${shared}`, invitee.email);
    await call(invitee, 'post', `/invitations/${invitation.token}/accept`, 201);

    const opened = await call(invitee, 'get', `/me/modules/${shared}`, 200);
    expect(JSON.stringify(opened)).not.toContain('Private paper parent');
    const listed = await call(invitee, 'get', '/me/modules', 200);
    expect((listed.data as { id: string }[]).map((row) => row.id)).toContain(
      shared,
    );
    await call(invitee, 'get', `/me/projects/${parent}`, 404);
    await call(invitee, 'get', `/me/modules/${sibling}`, 404);
    await call(outsider, 'get', `/me/modules/${shared}`, 404);

    await data.query('UPDATE projects SET archived_at = now() WHERE id = $1', [
      parent,
    ]);
    await call(invitee, 'get', `/me/modules/${shared}`, 404);
    const archivedList = await call(invitee, 'get', '/me/modules', 200);
    expect(
      (archivedList.data as { id: string }[]).map((row) => row.id),
    ).not.toContain(shared);
    await data.query('UPDATE projects SET archived_at = NULL WHERE id = $1', [
      parent,
    ]);
    await call(invitee, 'get', `/me/modules/${shared}`, 200);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/modules/${shared}/collaborators/${invitee.id}`,
      200,
    );
    await call(invitee, 'get', `/me/modules/${shared}`, 404);
  });

  it('does not extend project membership to its papers', async () => {
    await call(member, 'get', `/me/projects/${project}`, 200);
    await call(member, 'get', `/me/modules/${paper}`, 404);
  });

  it('lets only the project owner manage collaborators', async () => {
    const roster = `/tenant/${tenant}/projects/${project}/collaborators`;
    const { rows } = await data.query(
      'SELECT user_id FROM project_collaborators WHERE project_id = $1',
      [project],
    );
    expect(rows).toHaveLength(2);
    await call(member, 'delete', `${roster}/${owner.id}`, 403);
    await call(owner, 'delete', `${roster}/${owner.id}`, 403);
    await call(owner, 'patch', `${roster}/${member.id}`, 200, { role: 'Lead' });
    await call(owner, 'delete', `${roster}/${member.id}`, 200);
    await call(member, 'get', `/me/projects/${project}`, 404);
    await call(owner, 'post', roster, 201, {
      userId: member.id,
      role: 'Collaborator',
    });
    await call(member, 'get', `/me/projects/${project}`, 200);
  });

  it.each(['task', 'note'] as const)(
    'closes access when a shared %s becomes private',
    async (kind) => {
      const create = kind === 'task' ? createTask : createNote;
      const { id } = await create({ title: 'Closing', visibility: 'Shared' });
      const resource = `/tenant/${tenant}/${kind}s/${id}`;
      const accepted = await invite(`${kind}s/${id}`, member.email);
      const pending = await invite(`${kind}s/${id}`, outsider.email);
      await call(member, 'post', `/invitations/${accepted.token}/accept`, 201);
      await call(member, 'patch', `/me/${kind}s/${id}`, 200, {
        title: 'Edited by member',
      });
      await call(member, 'patch', `/me/${kind}s/${id}`, 403, {
        visibility: 'Private',
      });

      await call(owner, 'patch', resource, 200, { visibility: 'Private' });
      await call(member, 'get', `/me/${kind}s/${id}`, 404);
      await call(outsider, 'post', `/invitations/${pending.token}/accept`, 404);
      await call(null, 'get', `/invitations/${pending.token}`, 404);
      const draft = await call(owner, 'post', `${resource}/invitations`, 201, {
        email: member.email,
      });
      await call(
        owner,
        'post',
        `${resource}/invitations/${draft.id}/send`,
        409,
      );
      await call(owner, 'post', `${resource}/members`, 409, {
        userId: member.id,
      });

      await call(owner, 'patch', resource, 200, { visibility: 'Shared' });
      await call(member, 'get', `/me/${kind}s/${id}`, 404);
      await call(owner, 'post', `${resource}/members`, 201, {
        userId: member.id,
      });
      await call(member, 'get', `/me/${kind}s/${id}`, 200);
      await call(owner, 'delete', `${resource}/members/${member.id}`, 200);
      await call(member, 'get', `/me/${kind}s/${id}`, 404);
      await call(owner, 'delete', resource, 200);
    },
  );

  it('creates private work with linked papers and moves it between parents', async () => {
    const task = await createTask({
      title: 'Private task',
      visibility: 'Private',
      moduleId: paper,
      dueDate: '2027-01-18',
    });
    const note = await createNote({ title: 'Default note', content: 'Text' });
    await call(owner, 'patch', `/tenant/${tenant}/tasks/${task.id}`, 200, {
      moduleId: standalone,
    });
    await call(owner, 'patch', `/tenant/${tenant}/notes/${note.id}`, 200, {
      projectId: project,
    });
  });

  it.each(['project', 'project paper', 'standalone paper'])(
    'gives a task invitee the task in a %s and nothing around it',
    async (link) => {
      const invitee = await register('Invitee');
      const linked =
        link === 'project'
          ? { projectId: project }
          : { moduleId: link === 'project paper' ? paper : standalone };
      const task = await createTask({
        title: `Invited in a ${link}`,
        visibility: 'Shared',
        ...linked,
      });
      const sibling = await createTask({
        title: 'Not invited',
        visibility: 'Shared',
        ...linked,
      });
      const invitation = await invite(`tasks/${task.id}`, invitee.email);
      await call(invitee, 'get', `/me/tasks/${task.id}`, 404);
      await call(
        invitee,
        'post',
        `/invitations/${invitation.token}/accept`,
        201,
      );

      const mine = `/me/tasks/${task.id}`;
      const opened = await call(invitee, 'get', mine, 200);
      expect(JSON.stringify(opened)).not.toContain('Shared project');
      const listed = await call(invitee, 'get', '/me/tasks', 200);
      expect((listed as Json[]).map((row) => row.id as string)).toEqual([
        task.id,
      ]);
      await call(invitee, 'get', `/me/tasks/${sibling.id}`, 404);
      await call(invitee, 'get', `/me/projects/${project}`, 404);
      await call(invitee, 'get', `/me/modules/${paper}`, 404);
      await call(invitee, 'get', `/me/modules/${standalone}`, 404);
      await call(invitee, 'get', `/tenant/${tenant}/tasks`, 403);

      await call(invitee, 'patch', mine, 200, { status: 'Underway' });
      await call(invitee, 'post', `${mine}/description-entries`, 201, {
        content: 'Progress note',
      });
      await call(invitee, 'post', '/me/time-entries/timer/start', 201, {
        taskId: task.id,
      });
      await call(invitee, 'patch', mine, 403, { visibility: 'Private' });
      await call(invitee, 'patch', mine, 403, { projectId: null });
      await call(invitee, 'delete', mine, 403);
      const { rows } = await data.query(
        'SELECT module_id, project_id FROM tasks WHERE id = $1',
        [task.id],
      );
      expect(rows[0]).toMatchObject(
        'projectId' in linked
          ? { project_id: project, module_id: null }
          : { module_id: linked.moduleId },
      );
    },
  );

  it('keeps direct task access after project removal and removes it on creator revocation', async () => {
    const recipient = await register('TaskColleague');
    const parent = await call(
      owner,
      'post',
      `/tenant/${tenant}/projects`,
      201,
      {
        title: 'Project with independent task access',
      },
    );
    const task = await createTask({
      title: 'Shared with colleague',
      projectId: parent.id,
      visibility: 'Shared',
    });
    const sibling = await createTask({
      title: 'Unshared sibling',
      projectId: parent.id,
    });
    const projectInvite = await invite(
      `projects/${parent.id}`,
      recipient.email,
    );
    await call(
      recipient,
      'post',
      `/invitations/${projectInvite.token}/accept`,
      201,
    );
    await call(recipient, 'get', `/me/projects/${parent.id}`, 200);
    await call(recipient, 'get', `/me/tasks/${task.id}`, 404);

    const taskInvite = await invite(`tasks/${task.id}`, recipient.email);
    await call(
      recipient,
      'post',
      `/invitations/${taskInvite.token}/accept`,
      201,
    );
    await call(recipient, 'patch', `/me/tasks/${task.id}`, 200, {
      title: 'Renamed by colleague',
      projectId: parent.id,
    });
    await call(recipient, 'patch', `/me/tasks/${task.id}`, 403, {
      projectId: null,
    });
    await call(recipient, 'patch', `/me/tasks/${task.id}`, 403, {
      moduleId: standalone,
    });

    await call(
      owner,
      'delete',
      `/tenant/${tenant}/projects/${parent.id}/collaborators/${recipient.id}`,
      200,
    );
    await call(recipient, 'get', `/me/projects/${parent.id}`, 404);
    await call(recipient, 'get', `/me/tasks/${task.id}`, 200);
    await call(recipient, 'get', `/me/tasks/${sibling.id}`, 404);

    await call(owner, 'patch', `/me/tasks/${task.id}`, 200, {
      moduleId: standalone,
    });
    const opened = await call(recipient, 'get', `/me/tasks/${task.id}`, 200);
    expect(opened.moduleId).toBe(standalone);
    await call(recipient, 'get', `/me/modules/${standalone}`, 404);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/tasks/${task.id}/members/${recipient.id}`,
      200,
    );
    await call(recipient, 'get', `/me/tasks/${task.id}`, 404);
    const visible: { id: string }[] = await call(
      recipient,
      'get',
      '/me/tasks',
      200,
    );
    expect(visible.map(({ id }) => id)).not.toContain(task.id);
  });

  it('blocks project archive moves of another creator’s shared task', async () => {
    const source = await call(
      owner,
      'post',
      `/tenant/${tenant}/projects`,
      201,
      {
        title: 'Source project',
      },
    );
    const task = await createOtherUserTask(member, {
      projectId: source.id,
      shared: true,
    });
    await data.query(
      'INSERT INTO task_members (tenant_id, task_id, user_id) VALUES ($1, $2, $3)',
      [tenant, task, owner.id],
    );
    const path = `/tenant/${tenant}/projects/${source.id}`;
    await call(owner, 'post', `${path}/archive`, 409, {
      mode: 'move_contents',
      destinationProjectId: project,
    });
    const opened = await call(member, 'get', `/me/tasks/${task}`, 200);
    expect(opened.projectId).toBe(source.id);
    await call(owner, 'get', path, 200);
  });

  it('blocks paper archive moves of another creator’s private task', async () => {
    const source = await call(owner, 'post', `/tenant/${tenant}/modules`, 201, {
      shortTitle: 'Source paper',
    });
    const task = await createOtherUserTask(member, { moduleId: source.id });
    const own = await createTask({ title: 'Owner task', moduleId: source.id });
    const path = `/tenant/${tenant}/modules/${source.id}`;
    const payload = { mode: 'move_contents', destinationModuleId: standalone };

    await call(owner, 'get', `/me/tasks/${task}`, 404);
    await call(owner, 'post', `${path}/archive`, 409, payload);
    const before = await call(member, 'get', `/me/tasks/${task}`, 200);
    expect(before.moduleId).toBe(source.id);
    await call(owner, 'get', path, 200);

    await call(member, 'patch', `/me/tasks/${task}`, 200, { moduleId: null });
    await call(owner, 'post', `${path}/archive`, 201, payload);
    const moved = await call(owner, 'get', `/me/tasks/${own.id}`, 200);
    expect(moved.moduleId).toBe(standalone);
  });

  registerSharedListTests(() => ({ tenant, owner, data, register, call }));
  registerNoteInvitationTests(() => ({
    tenant,
    owner,
    register,
    call,
    data,
    privateLinkStatus: 404,
  }));

  it('revokes pending task links and uses the roster to revoke accepted access', async () => {
    const recipient = await register('TaskShareRecipient');
    const pendingTask = await createTask({
      title: 'Pending link',
      visibility: 'Shared',
    });
    const acceptedTask = await createTask({
      title: 'Accepted link',
      visibility: 'Shared',
    });
    const pendingScope = `tasks/${pendingTask.id}`;
    const acceptedScope = `tasks/${acceptedTask.id}`;
    const pending = await invite(pendingScope, recipient.email);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/${pendingScope}/invitations/${pending.id}`,
      200,
    );
    await call(recipient, 'post', `/invitations/${pending.token}/accept`, 404);
    await call(recipient, 'get', `/me/tasks/${pendingTask.id}`, 404);

    const accepted = await invite(acceptedScope, recipient.email);
    await call(recipient, 'post', `/invitations/${accepted.token}/accept`, 201);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/${acceptedScope}/invitations/${accepted.id}`,
      404,
    );
    await call(recipient, 'get', `/me/tasks/${acceptedTask.id}`, 200);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/${acceptedScope}/members/${recipient.id}`,
      200,
    );
    await call(recipient, 'get', `/me/tasks/${acceptedTask.id}`, 404);
  });

  it('does not let a lapsed invitee add themselves as a member', async () => {
    const invitee = await register('Lapsed');
    const task = await createTask({
      title: 'Lapsed',
      visibility: 'Shared',
      projectId: project,
    });
    const invitation = await invite(`tasks/${task.id}`, invitee.email);
    await call(owner, 'patch', `/me/tasks/${task.id}`, 200, {
      visibility: 'Private',
    });
    await call(invitee, 'post', `/invitations/${invitation.token}/accept`, 404);
    const own = await call(invitee, 'post', '/workspaces', 201, {
      name: 'Back door',
    });

    await call(
      invitee,
      'post',
      `/tenant/${own.id}/tasks/${task.id}/members`,
      404,
      { userId: invitee.id },
    );
    await call(invitee, 'get', `/me/tasks/${task.id}`, 404);
  });

  it('answers the parent check only for the caller’s own tasks', async () => {
    const task = await createTask({ title: 'Probe', projectId: project });
    const answer = async (person: Person) => {
      await data.query('BEGIN');
      await data.query('SET LOCAL ROLE research_tracker_app');
      await data.query("SELECT set_config('app.current_user_id', $1, true)", [
        person.id,
      ]);
      const { rows } = await data.query(
        'SELECT public.task_parents_active($1) AS active',
        [task.id],
      );
      await data.query('ROLLBACK');
      return rows[0].active as boolean;
    };
    expect(await answer(owner)).toBe(true);
    expect(await answer(outsider)).toBe(false);
  });

  it('links funding to accessible papers and hides it from project members', async () => {
    const funding = await call(
      owner,
      'post',
      `/tenant/${tenant}/fundings`,
      201,
      {
        fundingBody: 'Synthetic council',
        applicationDeadline: '2027-01-20',
        projectIds: [],
        moduleIds: [paper, standalone],
      },
    );
    const detail = await call(
      owner,
      'get',
      `/tenant/${tenant}/fundings/${funding.id}`,
      200,
    );
    expect(JSON.stringify(detail)).toContain(standalone);
    // Give a member workspace access so only the record policy is under test.
    await data.query(
      `INSERT INTO tenant_memberships (tenant_id, user_id, role, status, invited_at, joined_at)
       VALUES ($1, $2, 'member', 'active', now(), now())`,
      [tenant, member.id],
    );
    // The member accepted the standalone paper earlier, so access is explicit.
    await call(member, 'get', `/tenant/${tenant}/fundings/${funding.id}`, 200);
    const viaPaper = await call(
      owner,
      'post',
      `/tenant/${tenant}/fundings`,
      201,
      {
        fundingBody: 'Project paper only',
        projectIds: [],
        moduleIds: [paper],
      },
    );
    await call(member, 'get', `/tenant/${tenant}/fundings/${viaPaper.id}`, 404);
    const viaProject = await call(
      owner,
      'post',
      `/tenant/${tenant}/fundings`,
      201,
      {
        fundingBody: 'Shared project funding',
        projectIds: [project],
        moduleIds: [],
      },
    );
    const conference = await call(
      owner,
      'post',
      `/tenant/${tenant}/conferences`,
      201,
      { name: 'Synthetic conference', moduleIds: [paper, standalone] },
    );
    const exported = (await call(member, 'get', '/me/data-export', 200))
      .collections as ExportCollections;
    expect(exported.fundings.map((row) => row.id).sort()).toEqual(
      [funding.id, viaProject.id].sort(),
    );
    expect(exported.fundingPapers).toMatchObject([
      { funding_id: funding.id, module_id: standalone },
    ]);
    expect(exported.fundingProjects).toMatchObject([
      { funding_id: viaProject.id, project_id: project },
    ]);
    expect(exported.conferencePapers).toMatchObject([
      { conference_id: conference.id, module_id: standalone },
    ]);
    const outsiderExport = await call(outsider, 'get', '/me/data-export', 200);
    expect(outsiderExport.collections.fundings).toEqual([]);
    expect(outsiderExport.collections.fundingPapers).toEqual([]);
    expect(outsiderExport.collections.fundingProjects).toEqual([]);
    expect(outsiderExport.collections.conferencePapers).toEqual([]);
    await call(member, 'post', `/tenant/${tenant}/fundings`, 403, {
      fundingBody: 'Cannot link',
      projectIds: [],
      moduleIds: [paper],
    });
  });

  it('stops a paper collaborator from moving the paper into their own project', async () => {
    const own = await call(member, 'post', `/tenant/${tenant}/projects`, 201, {
      title: 'Member project',
    });
    await call(member, 'patch', `/me/modules/${standalone}`, 403, {
      projectId: own.id,
    });
    await call(owner, 'patch', `/me/modules/${standalone}`, 200, {
      projectId: project,
    });
    await call(owner, 'patch', `/me/modules/${standalone}`, 200, {
      projectId: null,
    });
  });

  it('limits directory search to collaborators and saved contacts', async () => {
    const search = async (person: Person, q: string) => {
      const rows = (await call(
        person,
        'get',
        `/users/search?q=${q}`,
        200,
      )) as Array<{ id: string }>;
      return rows.map(({ id }) => id);
    };
    expect(await search(owner, 'Member')).toContain(member.id);
    expect(await search(outsider, 'Member')).toEqual([]);
    expect(await search(outsider, '%25')).toEqual([]);
  });

  it('stops outstanding links while the parent project is archived', async () => {
    const archived = (
      await call(owner, 'post', `/tenant/${tenant}/projects`, 201, {
        title: 'Archive me',
      })
    ).id;
    const invitation = await invite(`projects/${archived}`, outsider.email);
    const path = `/tenant/${tenant}/projects/${archived}`;
    await call(owner, 'post', `${path}/archive`, 201, {
      mode: 'archive_contents',
    });
    await call(null, 'get', `/invitations/${invitation.token}`, 410);
    await call(
      outsider,
      'post',
      `/invitations/${invitation.token}/accept`,
      410,
    );
    await call(owner, 'post', `${path}/restore`, 201);
    await call(
      outsider,
      'post',
      `/invitations/${invitation.token}/accept`,
      201,
    );
  });

  it('summarizes visible tasks across pages and the seven-day deadline window', async () => {
    const person = await register('DeadlineOwner');
    const workspace = (
      await call(person, 'post', '/workspaces', 201, {
        name: 'Deadline workspace',
      })
    ).id;
    const base = `/tenant/${workspace}/tasks`;
    for (const task of [
      { title: 'Today', dueDate: '2027-01-18', priority: 'Critical' },
      { title: 'Day six', dueDate: '2027-01-24', priority: 'High' },
      { title: 'Day seven', dueDate: '2027-01-25', priority: 'Medium' },
      { title: 'Overdue', dueDate: '2027-01-17', priority: 'Low' },
      { title: 'Undated', priority: 'High' },
      {
        title: 'Completed',
        dueDate: '2027-01-18',
        priority: 'Critical',
        status: 'Complete',
      },
    ]) {
      await call(person, 'post', base, 201, task);
    }
    await data.query(
      `INSERT INTO tasks (tenant_id, created_by, title, due_date, priority_id, visibility_id)
       SELECT $1, $2, 'Hidden task', '2027-01-18',
         (SELECT id FROM "enum" WHERE category = 'importance' AND value = 'Critical'),
         (SELECT id FROM "enum" WHERE category = 'visibility' AND value = 'Private')`,
      [workspace, outsider.id],
    );

    const all = await call(
      person,
      'get',
      `${base}?pageSize=1&today=2027-01-18`,
      200,
    );
    expect(all.data).toHaveLength(1);
    expect(all.meta.totalItems).toBe(6);
    expect(all.summary).toEqual({
      open: 5,
      overdue: 1,
      dueSoon: 2,
      critical: 1,
      high: 2,
      medium: 1,
      low: 1,
    });

    const window = await call(
      person,
      'get',
      `${base}?pageSize=1&today=2027-01-18&due=7`,
      200,
    );
    expect(window.data).toHaveLength(1);
    expect(window.meta.totalItems).toBe(3); // Includes the completed task in the window.
    expect(window.summary.open).toBe(2);

    const calendar = await call(
      person,
      'get',
      `${base}?pageSize=all&today=2027-01-18&calendarFrom=2027-01-18&calendarThrough=2027-01-24`,
      200,
    );
    expect(calendar.meta.totalItems).toBe(3);
    const calendarTitles = (calendar.data as { title: string }[])
      .map((task) => task.title)
      .sort();
    expect(calendarTitles).toEqual(['Completed', 'Day six', 'Today']);
    expect(calendar.summary).toEqual({
      open: 2,
      overdue: 0,
      dueSoon: 2,
      critical: 1,
      high: 1,
      medium: 0,
      low: 0,
    });
  });

  it('serves every workspace overview to its owner', async () => {
    for (const path of [
      'projects',
      'projects/archived',
      'modules',
      'modules/archived',
      'tasks',
      'notes',
      'fundings',
      'conferences',
      'conferences/calendar',
      'calendar-events',
      'calendar-events/milestones',
      'due-reminders?today=2027-01-18',
      'hdr-people',
      'hdr-people/counts',
      'reviews/deadlines',
      'reviews/journal',
      'reviews/examination',
      'professional-records/service',
      'professional-records/ethics',
      'members',
      'me/preferences',
      'module-pipeline-stages',
    ]) {
      await call(owner, 'get', `/tenant/${tenant}/${path}`, 200);
    }
    for (const path of ['projects', 'modules', 'tasks', 'notes']) {
      await call(owner, 'get', `/me/${path}`, 200);
    }
    const range = 'calendarFrom=2027-01-01&calendarThrough=2027-01-31';
    for (const path of [
      'tasks',
      'notes',
      'fundings',
      'conferences/calendar',
      'calendar-events',
      'calendar-events/milestones',
      'reviews/deadlines',
    ]) {
      await call(owner, 'get', `/tenant/${tenant}/${path}?${range}`, 200);
    }
    await call(owner, 'get', '/me/data-export', 200);
  });

  it('rejects a suspended account that still holds a valid token', async () => {
    const suspended = await register('Suspended');
    await data.query("UPDATE users SET status = 'suspended' WHERE id = $1", [
      suspended.id,
    ]);
    await call(suspended, 'get', '/me', 403);
    await call(suspended, 'get', '/me/projects', 403);
  });

  it('keeps an account active when deletion could affect a duplicate email', async () => {
    const person = await register('Duplicate');
    await data.query(
      `INSERT INTO users (id, email, display_name) VALUES ($1, $2, 'Older row')`,
      [randomUUID(), person.email.toUpperCase()],
    );
    const response = await request(app.getHttpServer())
      .delete('/api/v1/me')
      .set(
        'Authorization',
        `Bearer ${token(person, [
          { method: 'password', timestamp: Math.floor(Date.now() / 1000) },
        ])}`,
      );
    expect(response.status).toBe(409);
    await call(person, 'get', '/me', 200);
  });

  it('closes invitations whose sender is being deleted', async () => {
    const sender = await register('Sender');
    const workspace = (
      await call(sender, 'post', '/workspaces', 201, { name: 'Sender' })
    ).id;
    const shared = (
      await call(sender, 'post', `/tenant/${workspace}/projects`, 201, {
        title: 'Sender project',
      })
    ).id;
    const base = `/tenant/${workspace}/projects/${shared}/invitations`;
    const draft = await call(sender, 'post', base, 201, {
      email: outsider.email,
    });
    const sent = await call(sender, 'post', `${base}/${draft.id}/send`, 201);
    await data.query(
      "UPDATE users SET status = 'deletion_pending' WHERE id = $1",
      [sender.id],
    );
    await call(
      outsider,
      'post',
      `/invitations/${sent.acceptanceToken}/accept`,
      410,
    );
  });

  it('deletes an account with its data after a recent password check', async () => {
    const leaver = await register('Leaver');
    const workspace = (
      await call(leaver, 'post', '/workspaces', 201, { name: 'Leaving' })
    ).id;
    const module = await call(
      leaver,
      'post',
      `/tenant/${workspace}/modules`,
      201,
      { shortTitle: 'Leaving paper' },
    );
    await call(leaver, 'post', `/tenant/${workspace}/tasks`, 201, {
      title: 'Leaving task',
      visibility: 'Shared',
      moduleId: module.id,
    });
    const joined = await invite(`projects/${project}`, leaver.email);
    await call(leaver, 'post', `/invitations/${joined.token}/accept`, 201);
    await invite(`modules/${standalone}`, leaver.email.toUpperCase());

    const remove = (amr?: Json[]) =>
      request(app.getHttpServer())
        .delete('/api/v1/me')
        .set('Authorization', `Bearer ${token(leaver, amr)}`);
    const now = Math.floor(Date.now() / 1000);
    expect((await remove()).status).toBe(403);
    expect(
      (await remove([{ method: 'password', timestamp: now - 900 }])).status,
    ).toBe(403);
    const recent = [{ method: 'password', timestamp: now }];

    // Auth is unavailable: access stops and an operator can resume later.
    auth.deleteUser.mockRejectedValueOnce(new ServiceUnavailableException());
    expect((await remove(recent)).status).toBe(503);
    await call(leaver, 'get', '/me', 403);
    const pending = await data.query('SELECT status FROM users WHERE id = $1', [
      leaver.id,
    ]);
    expect(pending.rows).toEqual([{ status: 'deletion_pending' }]);

    await finishPendingDeletion(leaver.id);
    expect(auth.deleteUser).toHaveBeenLastCalledWith(leaver.sub);
    await call(leaver, 'get', '/me', 401);
    const { rows } = await data.query(
      `SELECT (SELECT count(*)::int FROM users WHERE id = $1) AS users,
              (SELECT count(*)::int FROM tenants WHERE id = $2) AS tenants,
              (SELECT count(*)::int FROM project_collaborators WHERE user_id = $1) AS rosters,
              (SELECT count(*)::int FROM project_invitations WHERE lower(email) = $3) AS sent,
              (SELECT count(*)::int FROM module_invitations WHERE lower(email) = $3) AS papers`,
      [leaver.id, workspace, leaver.email.toLowerCase()],
    );
    expect(rows).toEqual([
      { users: 0, tenants: 0, rosters: 0, sent: 0, papers: 0 },
    ]);
    await call(owner, 'get', `/tenant/${tenant}/projects/${project}`, 200);
  });
});
