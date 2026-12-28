import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { DrizzleService } from '../../db/drizzle.service';
import { SupabaseAdminService } from '../auth/supabase-admin.service';
import { UsersService } from './users.service';

// Run against a disposable local Postgres instance with this dedicated role.
// The fixture tables are connection-local and deliberately have no RLS.
const port = process.env.USER_DIRECTORY_TEST_POSTGRES_PORT;
const describeWithLocalPostgres = port ? describe : describe.skip;

describeWithLocalPostgres('user directory authorization in PostgreSQL', () => {
  let client: Client;
  let service: UsersService;
  const caller = '00000000-0000-4000-8000-000000000001';
  const outsider = '00000000-0000-4000-8000-000000000002';
  const former = '00000000-0000-4000-8000-000000000003';
  const tenant = '00000000-0000-4000-8000-000000000004';
  const otherTenant = '00000000-0000-4000-8000-000000000005';
  const entity = '00000000-0000-4000-8000-000000000006';
  const relatedUsers = [
    [
      'project',
      'project_collaborators',
      '00000000-0000-4000-8000-000000000011',
    ],
    ['module', 'module_collaborators', '00000000-0000-4000-8000-000000000012'],
    ['task', 'task_members', '00000000-0000-4000-8000-000000000013'],
    ['note', 'note_members', '00000000-0000-4000-8000-000000000014'],
  ] as const;

  beforeAll(async () => {
    client = new Client({
      host: '127.0.0.1',
      port: Number(port),
      user: 'flow_security_test',
      password: 'flow_security_test',
      database: 'postgres',
      ssl: false,
      connectionTimeoutMillis: 5_000,
    });
    await client.connect();
    service = new UsersService(
      { db: drizzle(client) } as unknown as DrizzleService,
      {} as SupabaseAdminService,
    );

    await client.query(`CREATE TEMP TABLE users (
      id uuid, display_name text, email text, institution text,
      status text, updated_at timestamptz DEFAULT now()
    )`);
    await client.query(
      `INSERT INTO users (id, display_name, email, status) VALUES
        ($1, 'Caller', 'caller@example.test', 'active'),
        ($2, 'Outsider', 'outsider@example.test', 'active'),
        ($3, 'Former Peer', 'former@example.test', 'suspended')`,
      [caller, outsider, former],
    );

    for (const [kind, table, peer] of relatedUsers) {
      await client.query(`CREATE TEMP TABLE ${table} (
        tenant_id uuid, ${kind}_id uuid, user_id uuid
      );
      CREATE TEMP TABLE ${kind}_invitations (
        invited_by uuid, name text, email text, affiliation text,
        updated_at timestamptz DEFAULT now()
      )`);
      await client.query(
        `INSERT INTO users (id, display_name, email, status)
         VALUES ($1, $2, $3, 'active')`,
        [peer, `${kind} Peer`, `${kind}@example.test`],
      );
      await client.query(
        `INSERT INTO ${table} VALUES
          ($1, $2, $3), ($1, $2, $4), ($1, $2, $5), ($6, $2, $7)`,
        [tenant, entity, caller, peer, former, otherTenant, outsider],
      );
    }

    await client.query(
      `INSERT INTO project_invitations (invited_by, name, email, affiliation) VALUES
        ($1, 'Saved Contact', 'saved@example.test', 'Saved Institution'),
        ($1, 'Saved Name Only', NULL, 'Another Institution'),
        ($2, 'Private Contact', 'private@example.test', NULL),
        ($1, 'Project Alias', 'project@example.test', 'Known Institution'),
        ($1, 'Contact with % punctuation', NULL, NULL)`,
      [caller, outsider],
    );
  });

  afterAll(async () => {
    await client?.end();
  });

  it('finds active co-collaborators and the caller’s contacts without RLS', async () => {
    const results = await service.search('example.test', caller);

    expect(results.map((result) => result.id).sort()).toEqual(
      [
        caller,
        ...relatedUsers.map(([, , peer]) => peer),
        'contact:saved@example.test',
      ].sort(),
    );
    expect(await service.search('project alias', caller)).toEqual([
      {
        id: relatedUsers[0][2],
        displayName: 'project Peer',
        email: 'project@example.test',
        affiliation: 'Known Institution',
      },
    ]);
    expect(await service.search('saved name only', caller)).toEqual([
      {
        id: 'contact:name:saved name only',
        displayName: 'Saved Name Only',
        email: null,
        affiliation: 'Another Institution',
      },
    ]);
  });

  it('treats wildcard characters in search text literally', async () => {
    expect(await service.search('%', caller)).toEqual([
      {
        id: 'contact:name:contact with % punctuation',
        displayName: 'Contact with % punctuation',
        email: null,
        affiliation: null,
      },
    ]);
    expect(await service.search('_', caller)).toEqual([]);
  });
});
