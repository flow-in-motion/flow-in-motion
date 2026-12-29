import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { join } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Client } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types';
import { registerNoteInvitationTests } from './note-invitation-access';

/**
 * What accepting a task invitation grants, checked through the complete API as
 * the least-privileged runtime login. Supply FLOW_E2E_ADMIN_URL for the
 * `postgres` database of a disposable loopback cluster that has no application
 * roles. Supabase Auth is stubbed and every record is synthetic.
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
type Json = Record<string, unknown>;
/** The response fields these checks read. */
interface Body {
  id: string;
  acceptanceToken: string;
}
type Method = 'get' | 'post' | 'patch' | 'delete';

describeWithPostgres('task invitation access on PostgreSQL', () => {
  jest.setTimeout(120_000);

  const database = `flow_invite_${randomUUID().replace(/-/g, '')}`;
  let app: INestApplication<App>;
  let admin: Client;
  let data: Client;
  let createdDatabase = false;

  let tenant = '';
  let project = '';
  let owner: Person;
  let invitee: Person;
  let colleague: Person;

  function token(person: Pick<Person, 'sub' | 'email' | 'name'>) {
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
      },
    )}`;
    return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
  }

  async function call(
    person: Person | null,
    method: Method,
    path: string,
    expected: number,
    body?: Json,
  ): Promise<Body> {
    const pending = request(app.getHttpServer())[method](`/api/v1${path}`);
    if (person) void pending.set('Authorization', `Bearer ${token(person)}`);
    const response = await (body ? pending.send(body) : pending);
    if (response.status !== expected) {
      throw new Error(
        `${method.toUpperCase()} ${path} returned ${response.status}, expected ${expected}: ${response.text}`,
      );
    }
    return response.body as Body;
  }

  /** A list response, reduced to its record IDs. */
  async function ids(person: Person, path: string): Promise<string[]> {
    const rows = (await call(person, 'get', path, 200)) as unknown as Body[];
    return rows.map((row) => row.id);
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

  async function createProject(title: string): Promise<string> {
    const path = `/tenant/${tenant}/projects`;
    return (await call(owner, 'post', path, 201, { title })).id;
  }

  async function createTask(values: Json): Promise<string> {
    const path = `/tenant/${tenant}/tasks`;
    const body = { visibility: 'Shared', ...values };
    return (await call(owner, 'post', path, 201, body)).id;
  }

  async function createPaper(values: Json): Promise<string> {
    const path = `/tenant/${tenant}/modules`;
    return (await call(owner, 'post', path, 201, values)).id;
  }

  async function invite(taskId: string, email: string): Promise<string> {
    const base = `/tenant/${tenant}/tasks/${taskId}/invitations`;
    const draft = await call(owner, 'post', base, 201, { email });
    const sent = await call(owner, 'post', `${base}/${draft.id}/send`, 201);
    return sent.acceptanceToken;
  }

  const accept = (person: Person, invitation: string, expected = 201) =>
    call(person, 'post', `/invitations/${invitation}/accept`, expected);

  async function memberIds(taskId: string): Promise<string[]> {
    const { rows } = await data.query(
      'SELECT user_id FROM task_members WHERE task_id = $1',
      [taskId],
    );
    return rows.map((row) => row.user_id as string);
  }

  async function linkage(taskId: string): Promise<Json> {
    const { rows } = await data.query(
      'SELECT project_id, module_id FROM tasks WHERE id = $1',
      [taskId],
    );
    return rows[0] as Json;
  }

  async function createOtherUserTask(parent: {
    projectId?: string;
    moduleId?: string;
  }) {
    const { rows } = await data.query<{ id: string }>(
      `INSERT INTO tasks (tenant_id, created_by, title, project_id, module_id)
       VALUES ($1, $2, 'Created by another user', $3, $4) RETURNING id`,
      [tenant, colleague.id, parent.projectId ?? null, parent.moduleId ?? null],
    );
    const otherTask = rows[0];
    if (!otherTask) throw new Error('Could not create a second creator’s task');
    return otherTask.id;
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
      POSTGRES_MIGRATION_HOST: connection.host,
      POSTGRES_MIGRATION_PORT: String(connection.port),
      POSTGRES_MIGRATION_SSL_MODE: 'disable',
      POSTGRES_MIGRATION_USER: 'research_tracker_migration',
      POSTGRES_MIGRATION_PASSWORD: randomUUID(),
      POSTGRES_RUNTIME_USER: 'research_tracker_app',
      POSTGRES_RUNTIME_PASSWORD: randomUUID(),
    };
    const migrations = join(__dirname, '../../../database/migrations');
    const run = (args: string[]) =>
      execFileSync(process.execPath, args, {
        cwd: migrations,
        env: { ...process.env, ...settings },
        stdio: 'pipe',
      });

    // What Supabase provides before the first deployment.
    data = new Client({ ...connection, database });
    await data.connect();
    await data.query(
      'CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN; CREATE SCHEMA internal',
    );
    run(['scripts/bootstrap-roles.mjs']);
    await data.query(
      `GRANT CREATE, CONNECT ON DATABASE ${database} TO research_tracker_migration;
       GRANT CONNECT ON DATABASE ${database} TO research_tracker_app`,
    );
    run([join(migrations, 'node_modules/drizzle-kit/bin.cjs'), 'migrate']);
    await data.query('GRANT USAGE ON SCHEMA internal TO research_tracker_app');

    Object.assign(process.env, {
      POSTGRES_DB: database,
      POSTGRES_HOST: settings.POSTGRES_HOST,
      POSTGRES_PORT: settings.POSTGRES_PORT,
      POSTGRES_SSL_MODE: 'disable',
      POSTGRES_RUNTIME_USER: settings.POSTGRES_RUNTIME_USER,
      POSTGRES_RUNTIME_PASSWORD: settings.POSTGRES_RUNTIME_PASSWORD,
      SUPABASE_URL: supabaseUrl,
      SUPABASE_SECRET_KEY: 'synthetic',
      INVITATION_TOKEN_BYTES: '32',
      INVITATION_TOKEN_TTL_HOURS: '24',
      APP_URL: 'http://localhost:5173',
      LOG_LEVEL: 'silent',
      NODE_ENV: 'test',
    });
    // Configuration is read while these modules load.
    const { AppModule } = await import('../src/app.module');
    const { SupabaseAdminService } =
      await import('../src/modules/auth/supabase-admin.service');
    const { ValidationPipe } = await import('@nestjs/common');
    const fixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(SupabaseAdminService)
      .useValue({ assertUserExists: () => Promise.resolve() })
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

    owner = await register('Owner');
    invitee = await register('Invitee');
    colleague = await register('Colleague');
    tenant = (
      await call(owner, 'post', '/workspaces', 201, { name: 'Workspace' })
    ).id;
    project = await createProject('Confidential project');
  });

  afterAll(async () => {
    await app?.close();
    await data?.end();
    if (createdDatabase) {
      await admin.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
      // The bootstrap script also grants on the cluster's `postgres` database.
      await admin.query(
        'REVOKE ALL ON DATABASE postgres FROM research_tracker_migration, research_tracker_app',
      );
      await admin.query(`DROP ROLE IF EXISTS ${applicationRoles.join(', ')}`);
    }
    await admin?.end();
  });

  it.each(['project', 'project paper', 'standalone paper'])(
    'opens a task linked to a %s for an invitee outside it',
    async (link) => {
      const paper =
        link === 'project'
          ? undefined
          : await createPaper(
              link === 'project paper'
                ? { shortTitle: 'Secret paper', projectId: project }
                : { shortTitle: 'Secret paper' },
            );
      const task = await createTask({
        title: `Invited task in a ${link}`,
        ...(paper ? { moduleId: paper } : { projectId: project }),
      });
      const invitation = await invite(task, invitee.email);
      await call(invitee, 'get', `/me/tasks/${task}`, 404);

      await accept(invitee, invitation);

      const opened = await call(invitee, 'get', `/me/tasks/${task}`, 200);
      expect(opened.id).toBe(task);
      expect(JSON.stringify(opened)).not.toContain('Confidential project');
      expect(JSON.stringify(opened)).not.toContain('Secret paper');
      expect(await ids(invitee, '/me/tasks')).toContain(task);

      // The invitation reaches this task and nothing around it.
      if (paper) await call(invitee, 'get', `/me/modules/${paper}`, 404);
    },
  );

  it('grants one task and no other project data', async () => {
    const invited = await createTask({ title: 'Mine', projectId: project });
    const sibling = await createTask({ title: 'Sibling', projectId: project });
    await accept(invitee, await invite(invited, invitee.email));

    await call(invitee, 'get', `/me/tasks/${sibling}`, 404);
    await call(invitee, 'get', `/me/projects/${project}`, 404);
    for (const path of ['projects', 'modules', 'tasks']) {
      await call(invitee, 'get', `/tenant/${tenant}/${path}`, 403);
    }
    expect(await ids(invitee, '/me/tasks')).not.toContain(sibling);
    const projects = await call(invitee, 'get', '/me/projects', 200);
    expect(JSON.stringify(projects)).not.toContain(project);
  });

  it('lets the invitee work on the task without controlling it', async () => {
    const task = await createTask({ title: 'Work', projectId: project });
    await accept(invitee, await invite(task, invitee.email));
    const path = `/me/tasks/${task}`;
    const elsewhere = (
      await call(invitee, 'post', '/workspaces', 201, { name: 'Elsewhere' })
    ).id;
    const theirs = (
      await call(invitee, 'post', `/tenant/${elsewhere}/projects`, 201, {
        title: 'Invitee project',
      })
    ).id;

    await call(invitee, 'patch', path, 200, {
      status: 'Underway',
      visibility: 'Shared',
    });
    await call(invitee, 'post', `${path}/description-entries`, 201, {
      content: 'Progress note',
    });
    await call(invitee, 'post', `${path}/time-entries`, 201, {
      startedAt: '2026-12-01T09:00:00.000Z',
      minutes: 10,
    });
    await call(invitee, 'post', '/me/time-entries/timer/start', 201, {
      taskId: task,
    });

    await call(invitee, 'patch', path, 403, { visibility: 'Private' });
    await call(invitee, 'patch', path, 403, { projectId: null });
    await call(invitee, 'patch', path, 403, { projectId: theirs });
    await call(invitee, 'delete', path, 403);
    await call(
      invitee,
      'delete',
      `/tenant/${tenant}/tasks/${task}/members/${owner.id}`,
      403,
    );
    expect(await linkage(task)).toEqual({
      project_id: project,
      module_id: null,
    });
    expect((await memberIds(task)).sort()).toEqual(
      [owner.id, invitee.id].sort(),
    );
    await call(owner, 'get', path, 200);
  });

  it('lets a collaborator edit the task but reserves transfers for its creator', async () => {
    const parent = await createProject('Team project');
    const task = await createTask({ title: 'Team', projectId: parent });
    const base = `/tenant/${tenant}/projects/${parent}/invitations`;
    const draft = await call(owner, 'post', base, 201, {
      email: colleague.email,
    });
    const sent = await call(owner, 'post', `${base}/${draft.id}/send`, 201);
    await accept(colleague, sent.acceptanceToken);
    await accept(colleague, await invite(task, colleague.email));

    const path = `/me/tasks/${task}`;
    await call(colleague, 'get', `/me/projects/${parent}`, 200);
    await call(colleague, 'patch', path, 200, {
      projectId: parent,
      title: 'Updated by collaborator',
    });
    await call(colleague, 'patch', path, 403, { projectId: null });
    const destination = await createPaper({ shortTitle: 'Destination' });
    await call(colleague, 'patch', path, 403, { moduleId: destination });
    expect(await linkage(task)).toEqual({
      project_id: parent,
      module_id: null,
    });

    await call(owner, 'patch', path, 200, { moduleId: destination });
    expect(await linkage(task)).toEqual({
      project_id: null,
      module_id: destination,
    });
    await call(colleague, 'get', path, 200);
    await call(colleague, 'get', `/me/modules/${destination}`, 404);
    await call(owner, 'patch', path, 200, {
      projectId: null,
    });
    expect(await linkage(task)).toEqual({ project_id: null, module_id: null });
  });

  it('keeps explicit task access after project removal until the creator revokes it', async () => {
    const parent = await createProject('Project with independent task access');
    const task = await createTask({
      title: 'Explicit access',
      projectId: parent,
    });
    const sibling = await createTask({
      title: 'Unshared sibling',
      projectId: parent,
    });
    const projectPath = `/tenant/${tenant}/projects/${parent}`;
    const draft = await call(owner, 'post', `${projectPath}/invitations`, 201, {
      email: colleague.email,
    });
    const sent = await call(
      owner,
      'post',
      `${projectPath}/invitations/${draft.id}/send`,
      201,
    );
    await accept(colleague, sent.acceptanceToken);
    await call(colleague, 'get', `/me/projects/${parent}`, 200);
    await call(colleague, 'get', `/me/tasks/${task}`, 404);
    const invitation = await invite(task, colleague.email);
    await accept(colleague, invitation);

    await call(
      owner,
      'delete',
      `${projectPath}/collaborators/${colleague.id}`,
      200,
    );
    await call(colleague, 'get', `/me/projects/${parent}`, 404);
    await call(colleague, 'get', `/me/tasks/${task}`, 200);
    await call(colleague, 'get', `/me/tasks/${sibling}`, 404);
    expect(await ids(colleague, '/me/tasks')).toContain(task);

    const members = `/tenant/${tenant}/tasks/${task}/members`;
    await call(owner, 'get', members, 200);
    await call(owner, 'delete', `${members}/${colleague.id}`, 200);
    expect(await memberIds(task)).not.toContain(colleague.id);
    await call(colleague, 'get', `/me/tasks/${task}`, 404);
    expect(await ids(colleague, '/me/tasks')).not.toContain(task);
  });

  it('blocks project archive moves of a task shared by its creator', async () => {
    const source = await createProject('Source project');
    const destination = await createProject('Destination project');
    const task = await createOtherUserTask({ projectId: source });
    // Give the project owner explicit access to the task created by a colleague.
    await data.query(
      `INSERT INTO task_members (tenant_id, task_id, user_id) VALUES ($1, $2, $3)`,
      [tenant, task, owner.id],
    );
    const path = `/tenant/${tenant}/projects/${source}`;

    await call(owner, 'post', `${path}/archive`, 409, {
      mode: 'move_contents',
      destinationProjectId: destination,
    });
    expect(await linkage(task)).toEqual({
      project_id: source,
      module_id: null,
    });
    await call(owner, 'get', path, 200);
  });

  it('blocks paper archive moves of another creator’s private task', async () => {
    const source = await createPaper({ shortTitle: 'Source paper' });
    const destination = await createPaper({ shortTitle: 'Destination paper' });
    const own = await createTask({ title: 'Owner task', moduleId: source });
    const other = await createOtherUserTask({ moduleId: source });
    const path = `/tenant/${tenant}/modules/${source}`;
    const payload = { mode: 'move_contents', destinationModuleId: destination };

    await call(owner, 'get', `/me/tasks/${other}`, 404);
    await call(owner, 'post', `${path}/archive`, 409, payload);
    expect(await linkage(own)).toEqual({ project_id: null, module_id: source });
    expect(await linkage(other)).toEqual({
      project_id: null,
      module_id: source,
    });
    await call(owner, 'get', path, 200);

    await call(colleague, 'patch', `/me/tasks/${other}`, 200, {
      moduleId: null,
    });
    await call(owner, 'post', `${path}/archive`, 201, payload);
    expect(await linkage(own)).toEqual({
      project_id: null,
      module_id: destination,
    });
  });

  it('hides the task while its project is archived', async () => {
    const parent = await createProject('Archive me');
    const task = await createTask({ title: 'Archived', projectId: parent });
    await accept(invitee, await invite(task, invitee.email));
    const base = `/tenant/${tenant}/projects/${parent}`;

    await call(owner, 'post', `${base}/archive`, 201, {
      mode: 'archive_contents',
    });
    await call(invitee, 'get', `/me/tasks/${task}`, 404);
    await call(owner, 'post', `${base}/restore`, 201);
    await call(invitee, 'get', `/me/tasks/${task}`, 200);
  });

  it('refuses an invitation to a task that has since become private', async () => {
    const task = await createTask({ title: 'Withdrawn', projectId: project });
    const invitation = await invite(task, invitee.email);
    await call(owner, 'patch', `/me/tasks/${task}`, 200, {
      visibility: 'Private',
    });

    await accept(invitee, invitation, 410);

    expect(await memberIds(task)).not.toContain(invitee.id);
    await call(invitee, 'get', `/me/tasks/${task}`, 404);
  });

  it('does not let a lapsed invitee add themselves as a member', async () => {
    const task = await createTask({ title: 'Lapsed', projectId: project });
    const invitation = await invite(task, invitee.email);
    await call(owner, 'patch', `/me/tasks/${task}`, 200, {
      visibility: 'Private',
    });
    await accept(invitee, invitation, 410);
    const own = (
      await call(invitee, 'post', '/workspaces', 201, { name: 'Back door' })
    ).id;

    await call(invitee, 'post', `/tenant/${own}/tasks/${task}/members`, 404, {
      userId: invitee.id,
    });

    expect(await memberIds(task)).not.toContain(invitee.id);
    await call(invitee, 'get', `/me/tasks/${task}`, 404);
    expect(await ids(invitee, '/me/tasks')).not.toContain(task);
  });

  it('lets only the creator manage members of a shared task', async () => {
    const task = await createTask({ title: 'Roster', projectId: project });
    await accept(colleague, await invite(task, colleague.email));
    const members = `/tenant/${tenant}/tasks/${task}/members`;

    await call(owner, 'post', members, 409, { userId: owner.id });
    await call(owner, 'delete', `${members}/${colleague.id}`, 200);
    await call(owner, 'patch', `/me/tasks/${task}`, 200, {
      visibility: 'Private',
    });
    await call(owner, 'post', members, 409, { userId: colleague.id });
    expect(await memberIds(task)).toEqual([]);
  });

  it('refuses another account', async () => {
    const task = await createTask({ title: 'Addressed', projectId: project });
    const invitation = await invite(task, invitee.email);

    await accept(colleague, invitation, 403);

    expect(await memberIds(task)).not.toContain(colleague.id);
  });

  it('revokes pending links and uses the roster to revoke accepted access', async () => {
    const first = await createTask({ title: 'Pending link' });
    const second = await createTask({ title: 'Accepted link' });
    const firstPath = `/tenant/${tenant}/tasks/${first}/invitations`;
    const secondPath = `/tenant/${tenant}/tasks/${second}/invitations`;
    const draft = await call(owner, 'post', firstPath, 201, {
      email: invitee.email,
    });
    const pending = await call(
      owner,
      'post',
      `${firstPath}/${draft.id}/send`,
      201,
    );
    await call(owner, 'delete', `${firstPath}/${draft.id}`, 200);
    await accept(invitee, pending.acceptanceToken, 404);
    expect(await memberIds(first)).not.toContain(invitee.id);

    const otherDraft = await call(owner, 'post', secondPath, 201, {
      email: invitee.email,
    });
    const sent = await call(
      owner,
      'post',
      `${secondPath}/${otherDraft.id}/send`,
      201,
    );
    await accept(invitee, sent.acceptanceToken);
    await call(owner, 'delete', `${secondPath}/${otherDraft.id}`, 404);
    await call(invitee, 'get', `/me/tasks/${second}`, 200);
    await call(
      owner,
      'delete',
      `/tenant/${tenant}/tasks/${second}/members/${invitee.id}`,
      200,
    );
    await call(invitee, 'get', `/me/tasks/${second}`, 404);
  });

  registerNoteInvitationTests(() => ({ tenant, owner, register, call, data }));
});
