import {
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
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
  const sameEmail = jest.fn().mockResolvedValue([]);
  const select = () => ({
    from: () => ({ where: () => ({ limit: sameEmail }) }),
  });
  const db = { select, update, transaction };
  const admin = {
    assertUserExists: jest.fn().mockResolvedValue(undefined),
    deleteUser: jest.fn(),
  };
  const service = new AccountDeletionService(
    { db } as unknown as DrizzleService,
    admin as unknown as SupabaseAdminService,
  );
  return { service, admin, returning, update, transaction, sameEmail };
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

  it('keeps the account active when another account shares its email address', async () => {
    const { service, admin, update, sameEmail } = setup();
    sameEmail.mockResolvedValue([{ id: 'user-2' }]);
    await expect(service.deleteAccount(identity)).rejects.toThrow(
      ConflictException,
    );
    expect(update).not.toHaveBeenCalled();
    expect(admin.deleteUser).not.toHaveBeenCalled();
  });

  it('retries a deadlocked cleanup a limited number of times', async () => {
    const { service, transaction } = setup();
    const deadlock = Object.assign(new Error('Failed query'), {
      cause: { code: '40P01' },
    });
    transaction.mockRejectedValueOnce(deadlock).mockResolvedValue(undefined);
    await service.finishPendingDeletion(identity.id);
    expect(transaction).toHaveBeenCalledTimes(2);

    transaction.mockReset().mockRejectedValue(deadlock);
    await expect(service.finishPendingDeletion(identity.id)).rejects.toBe(
      deadlock,
    );
    expect(transaction).toHaveBeenCalledTimes(3);

    transaction.mockReset().mockRejectedValue(new Error('Auth unavailable'));
    await expect(service.finishPendingDeletion(identity.id)).rejects.toThrow(
      'Auth unavailable',
    );
    expect(transaction).toHaveBeenCalledTimes(1);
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
