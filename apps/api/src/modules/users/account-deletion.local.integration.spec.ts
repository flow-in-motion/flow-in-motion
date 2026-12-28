import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { DrizzleService } from '../../db/drizzle.service';
import { SupabaseAdminService } from '../auth/supabase-admin.service';
import { AccountDeletionService } from './account-deletion.service';

// Opt in with a disposable loopback PostgreSQL cluster. Use a single session
// and temporary tables so no application schema or credentials are needed.
const port = Number(process.env.DELETION_TEST_PG_PORT);
const local = port ? describe : describe.skip;
local('account deletion across independent PostgreSQL commits', () => {
  const identity = {
    id: '00000000-0000-4000-8000-000000000001',
    externalAuthId: 'auth-1',
  };
  const invitationTables = [
    'invitations',
    'project_invitations',
    'module_invitations',
    'task_invitations',
    'note_invitations',
  ];
  const admin = { assertUserExists: jest.fn(), deleteUser: jest.fn() };
  let client: Client;
  let service: AccountDeletionService;

  beforeEach(async () => {
    jest.resetAllMocks();
    client = new Client({
      host: '127.0.0.1',
      port,
      database: 'postgres',
      user: 'deletion_test',
      ssl: false,
    });
    await client.connect();
    await client.query(`
      SET search_path TO pg_temp;
      CREATE TEMP TABLE users (
        id uuid PRIMARY KEY, email text, external_auth_id text, status text,
        updated_at timestamptz
      );
      INSERT INTO users VALUES ('${identity.id}', 'me@example.test', 'auth-1', 'active');
    `);
    for (const table of invitationTables) {
      await client.query(`
        CREATE TEMP TABLE ${table} (email text);
        INSERT INTO ${table} VALUES ('Me@EXAMPLE.test'), ('other@example.test');
      `);
    }
    service = new AccountDeletionService(
      { db: drizzle(client) } as unknown as DrizzleService,
      admin as unknown as SupabaseAdminService,
    );
  });

  afterEach(async () => client.end());

  it('scopes deletion to the authenticated identity and its invitations', async () => {
    await expect(
      service.deleteAccount({ ...identity, externalAuthId: 'other' }),
    ).rejects.toThrow(NotFoundException);
    await expect(service.finishPendingDeletion(identity.id)).rejects.toThrow(
      NotFoundException,
    );
    expect(admin.deleteUser).not.toHaveBeenCalled();
    await service.deleteAccount(identity);
    expect(admin.deleteUser).toHaveBeenCalledWith('auth-1');
    expect((await client.query('SELECT * FROM users')).rows).toEqual([]);
    for (const table of invitationTables) {
      expect((await client.query(`SELECT * FROM ${table}`)).rows).toEqual([
        { email: 'other@example.test' },
      ]);
    }
  });

  it('keeps the account blocked and rolls back app cleanup on Auth failure', async () => {
    admin.deleteUser.mockRejectedValueOnce(new Error('Auth unavailable'));
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect((await client.query('SELECT status FROM users')).rows).toEqual([
      { status: 'deletion_pending' },
    ]);
    expect((await client.query('SELECT * FROM invitations')).rows).toHaveLength(
      2,
    );
    await service.finishPendingDeletion(identity.id);
    expect((await client.query('SELECT * FROM users')).rows).toEqual([]);
  });

  it('can recover after Auth succeeded but the database rejected COMMIT', async () => {
    await client.query(`
      CREATE TEMP TABLE blocker (
        user_id uuid REFERENCES users(id) DEFERRABLE INITIALLY DEFERRED
      );
      INSERT INTO blocker SELECT id FROM users;
    `);
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(admin.deleteUser).toHaveBeenCalledWith('auth-1');
    expect((await client.query('SELECT status FROM users')).rows).toEqual([
      { status: 'deletion_pending' },
    ]);
    await client.query('DELETE FROM blocker');
    await service.finishPendingDeletion(identity.id);
    expect((await client.query('SELECT * FROM users')).rows).toEqual([]);
  });
});
