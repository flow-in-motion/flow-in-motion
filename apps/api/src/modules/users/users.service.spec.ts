import { UsersService } from './users.service';
import { DrizzleService } from '../../db/drizzle.service';
import {
  requestContextStorage,
  type RequestContext,
} from '../../db/request-context';
import { PgDialect } from 'drizzle-orm/pg-core';
import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { SupabaseAdminService } from '../auth/supabase-admin.service';

describe('UsersService', () => {
  describe('findOrProvisionFromPrincipal', () => {
    it('creates an application user from verified Supabase claims', async () => {
      const created = {
        id: 'user-1',
        externalAuthId: 'supabase-user-1',
        email: 'person@example.com',
        displayName: 'Person Example',
        status: 'active',
      };
      const existingWhere = jest.fn().mockResolvedValue([]);
      const emailWhere = jest.fn().mockResolvedValue([]);
      const select = jest
        .fn()
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({ where: existingWhere }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValue({ where: emailWhere }),
        });
      const returning = jest.fn().mockResolvedValue([created]);
      const values = jest
        .fn()
        .mockReturnValue({ onConflictDoNothing: () => ({ returning }) });
      const insert = jest.fn().mockReturnValue({ values });
      const drizzle = {
        db: { select, insert },
      } as unknown as DrizzleService;
      const assertUserExists = jest.fn().mockResolvedValue(undefined);
      const supabaseAdmin = {
        assertUserExists,
      } as unknown as SupabaseAdminService;
      const service = new UsersService(drizzle, supabaseAdmin);

      const execute = jest.fn((query: Parameters<PgDialect['sqlToQuery']>[0]) =>
        Promise.resolve(new PgDialect().sqlToQuery(query)),
      );
      const context = {
        tenantId: null,
        userId: null,
        tx: { execute },
      } as unknown as RequestContext;

      await expect(
        requestContextStorage.run(context, () =>
          service.findOrProvisionFromPrincipal({
            sub: 'supabase-user-1',
            email: ' Person@Example.com ',
            displayName: ' Person Example ',
          }),
        ),
      ).resolves.toEqual(created);

      await expect(execute.mock.results[0]?.value).resolves.toMatchObject({
        sql: "select set_config('app.current_user_id', $1, true)",
        params: [created.id],
      });
      expect(context.userId).toBe(created.id);

      expect(values).toHaveBeenCalledWith({
        externalAuthId: 'supabase-user-1',
        email: 'person@example.com',
        displayName: 'Person Example',
        status: 'active',
      });
      expect(assertUserExists).toHaveBeenCalledWith('supabase-user-1');
    });

    it('returns the user another request created at the same moment', async () => {
      const created = {
        id: 'user-1',
        externalAuthId: 'supabase-user-1',
        email: 'person@example.com',
        displayName: 'Person Example',
        status: 'active',
      };
      // 1st select: no user yet. 2nd: no one with this email. 3rd: after the
      // insert was skipped, the row the concurrent request created.
      const where = jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([created]);
      const select = jest
        .fn()
        .mockReturnValue({ from: jest.fn().mockReturnValue({ where }) });
      const returning = jest.fn().mockResolvedValue([]);
      const insert = jest.fn().mockReturnValue({
        values: () => ({ onConflictDoNothing: () => ({ returning }) }),
      });
      const service = new UsersService(
        { db: { select, insert } } as unknown as DrizzleService,
        {
          assertUserExists: jest.fn().mockResolvedValue(undefined),
        } as unknown as SupabaseAdminService,
      );

      await expect(
        service.findOrProvisionFromPrincipal({
          sub: 'supabase-user-1',
          email: 'person@example.com',
        }),
      ).resolves.toEqual(created);
      expect(where).toHaveBeenCalledTimes(3);
    });

    it('requires an email claim when provisioning a new user', async () => {
      const where = jest.fn().mockResolvedValue([]);
      const drizzle = {
        db: {
          select: jest.fn().mockReturnValue({
            from: jest.fn().mockReturnValue({ where }),
          }),
        },
      } as unknown as DrizzleService;
      const supabaseAdmin = {
        assertUserExists: jest.fn().mockResolvedValue(undefined),
      } as unknown as SupabaseAdminService;
      const service = new UsersService(drizzle, supabaseAdmin);

      await expect(
        service.findOrProvisionFromPrincipal({ sub: 'supabase-user-1' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
    });

    it.each(['suspended', 'deletion_pending'])(
      'rejects provisioning against a linked account with status %s',
      async (status) => {
        const where = jest
          .fn()
          .mockResolvedValue([
            { id: 'user-1', email: 'person@example.com', status },
          ]);
        const update = jest.fn();
        const assertUserExists = jest.fn();
        const service = new UsersService(
          {
            db: { select: () => ({ from: () => ({ where }) }), update },
          } as unknown as DrizzleService,
          { assertUserExists } as unknown as SupabaseAdminService,
        );

        await expect(
          service.findOrProvisionFromPrincipal({ sub: 'supabase-user-1' }),
        ).rejects.toBeInstanceOf(ForbiddenException);

        expect(assertUserExists).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
      },
    );

    it('does not reactivate a suspended, unlinked account by matching its email', async () => {
      const where = jest
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ id: 'user-1', status: 'suspended' }]);
      const update = jest.fn();
      const service = new UsersService(
        {
          db: { select: () => ({ from: () => ({ where }) }), update },
        } as unknown as DrizzleService,
        { assertUserExists: jest.fn() } as unknown as SupabaseAdminService,
      );

      await expect(
        service.findOrProvisionFromPrincipal({
          sub: 'supabase-user-1',
          email: 'person@example.com',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(update).not.toHaveBeenCalled();
    });
  });

  describe('search', () => {
    it('maps registered users and reusable invitation contacts', async () => {
      const executeMock = jest.fn().mockResolvedValue({
        rows: [
          {
            id: 'user-1',
            display_name: 'Ann Registered',
            email: 'ann@example.com',
            affiliation: 'Research University',
          },
          {
            id: 'contact:sam@example.com',
            display_name: 'Sam Invited',
            email: 'sam@example.com',
            affiliation: 'Example Institute',
          },
        ],
      });
      const drizzle = {
        db: { execute: executeMock },
      } as unknown as DrizzleService;

      const service = new UsersService(drizzle, {} as SupabaseAdminService);

      const result = await service.search('example', 'user-owner');

      expect(executeMock).toHaveBeenCalledTimes(1);
      expect(result).toEqual([
        {
          id: 'user-1',
          displayName: 'Ann Registered',
          email: 'ann@example.com',
          affiliation: 'Research University',
        },
        {
          id: 'contact:sam@example.com',
          displayName: 'Sam Invited',
          email: 'sam@example.com',
          affiliation: 'Example Institute',
        },
      ]);
    });

    it('maps contacts saved with only a name and affiliation', async () => {
      const executeMock = jest.fn().mockResolvedValue({
        rows: [
          {
            id: 'contact:name:rita affiliated',
            display_name: 'Rita Affiliated',
            email: null,
            affiliation: 'Macquarie University',
          },
        ],
      });
      const drizzle = {
        db: { execute: executeMock },
      } as unknown as DrizzleService;

      const service = new UsersService(drizzle, {} as SupabaseAdminService);

      await expect(service.search('rita', 'user-owner')).resolves.toEqual([
        {
          id: 'contact:name:rita affiliated',
          displayName: 'Rita Affiliated',
          email: null,
          affiliation: 'Macquarie University',
        },
      ]);
    });

    it('returns an empty array without querying for a blank query', async () => {
      const executeMock = jest.fn();
      const drizzle = {
        db: { execute: executeMock },
      } as unknown as DrizzleService;

      const service = new UsersService(drizzle, {} as SupabaseAdminService);

      const result = await service.search('   ', 'user-owner');

      expect(result).toEqual([]);
      expect(executeMock).not.toHaveBeenCalled();
    });

    it('supports a custom result limit', async () => {
      const executeMock = jest.fn().mockResolvedValue({ rows: [] });
      const drizzle = {
        db: { execute: executeMock },
      } as unknown as DrizzleService;

      const service = new UsersService(drizzle, {} as SupabaseAdminService);

      await service.search('ann', 'user-owner', 3);

      expect(executeMock).toHaveBeenCalledTimes(1);
    });
  });
});
