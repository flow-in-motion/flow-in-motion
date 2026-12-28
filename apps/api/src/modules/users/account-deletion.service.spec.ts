import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { DrizzleService } from '../../db/drizzle.service';
import { requestContextStorage } from '../../db/request-context';
import { SupabaseAdminService } from '../auth/supabase-admin.service';
import { AccountDeletionService } from './account-deletion.service';

const identity = { id: 'user-1', externalAuthId: 'auth-1' };

function setup() {
  const returning = jest.fn().mockResolvedValue([{ id: identity.id }]);
  const update = jest.fn().mockReturnValue({
    set: () => ({ where: () => ({ returning }) }),
  });
  const transaction = jest.fn();
  const db = { update, transaction };
  const admin = {
    assertUserExists: jest.fn().mockResolvedValue(undefined),
    deleteUser: jest.fn(),
  };
  const service = new AccountDeletionService(
    { db } as unknown as DrizzleService,
    admin as unknown as SupabaseAdminService,
  );
  return { service, admin, returning, update, transaction };
}

describe('AccountDeletionService', () => {
  it('does not disable an account when Auth cannot confirm the identity', async () => {
    const { service, admin, update } = setup();
    admin.assertUserExists.mockRejectedValue(new ServiceUnavailableException());
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(update).not.toHaveBeenCalled();
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it('does not delete data if no active matching user was marked', async () => {
    const { service, admin, returning, transaction } = setup();
    returning.mockResolvedValue([]);
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      NotFoundException,
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it('refuses to start inside a transaction that could roll back the intent', async () => {
    const { service, admin, update } = setup();
    await expect(
      requestContextStorage.run(
        { tx: {} as DrizzleService['db'], tenantId: null, userId: identity.id },
        () => service.deleteAccount(identity),
      ),
    ).rejects.toThrow('independent commit');
    expect(update).not.toHaveBeenCalled();
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it('reports pending deletion without exposing the database error', async () => {
    const { service, transaction } = setup();
    transaction.mockRejectedValue(new Error('sensitive query details'));
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      'Account deletion is pending. Contact support to complete it.',
    );
  });
});
