import {
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  invitations,
  moduleInvitations,
  noteInvitations,
  projectInvitations,
  taskInvitations,
  users,
} from '@research-tracker/migrations';
import { and, eq, ne, sql } from 'drizzle-orm';
import { DrizzleService } from '../../db/drizzle.service';
import { getRequestContext } from '../../db/request-context';
import { SupabaseAdminService } from '../auth/supabase-admin.service';
import { userLookupCache } from './user-lookup-cache';

const PENDING = 'deletion_pending';
const MAX_ATTEMPTS = 3;

function isDeadlock(error: unknown): boolean {
  const failure = error as { code?: string; cause?: { code?: string } } | null;
  return (failure?.code ?? failure?.cause?.code) === '40P01';
}

@Injectable()
export class AccountDeletionService {
  constructor(
    private readonly drizzle: DrizzleService,
    private readonly supabaseAdmin: SupabaseAdminService,
  ) {}

  async deleteAccount(identity: {
    id: string;
    externalAuthId: string;
  }): Promise<void> {
    if (getRequestContext()) {
      throw new Error('Deletion requires an independent commit');
    }

    // Check configuration and the current identity before disabling access.
    await this.supabaseAdmin.assertUserExists(identity.externalAuthId);

    // The database refuses to clean up invitations that could belong to another
    // account. Find that out before this account loses access.
    const [ambiguous] = await this.drizzle.db
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          ne(users.id, identity.id),
          sql`lower(${users.email}) = (select lower(own.email) from users own where own.id = ${identity.id})`,
        ),
      )
      .limit(1);
    if (ambiguous) {
      throw new ConflictException(
        'This account needs support to be deleted because another account uses the same email address.',
      );
    }

    // Autocommit the intent first. A timeout, process exit or failed final
    // commit must never roll a deleted Auth identity back to active access.
    const [pending] = await this.drizzle.db
      .update(users)
      .set({ status: PENDING, updatedAt: new Date() })
      .where(
        and(
          eq(users.id, identity.id),
          eq(users.externalAuthId, identity.externalAuthId),
          eq(users.status, 'active'),
        ),
      )
      .returning({ id: users.id });

    userLookupCache.forget(identity);

    if (!pending) {
      throw new NotFoundException('User not found');
    }

    try {
      await this.finishPendingDeletion(pending.id);
    } catch {
      throw new ServiceUnavailableException(
        'Account deletion is pending. Contact support to complete it.',
      );
    }
  }

  // A cascade can deadlock with an invitation being accepted at the same time.
  // PostgreSQL rolls the attempt back in full, before Auth is contacted.
  async finishPendingDeletion(userId: string): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.runPendingDeletion(userId);
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !isDeadlock(error)) throw error;
      }
    }
  }

  // The operator recovery command can only resume a previously recorded
  // request. Serialize retries and derive both identifiers from that row.
  private async runPendingDeletion(userId: string): Promise<void> {
    await this.drizzle.db.transaction(async (tx) => {
      await tx.execute(
        sql`select set_config('app.current_user_id', ${userId}, true)`,
      );
      const matchesPending = and(
        eq(users.id, userId),
        eq(users.status, PENDING),
      );
      const [pending] = await tx
        .select({ email: users.email, externalAuthId: users.externalAuthId })
        .from(users)
        .where(matchesPending)
        .for('update');
      if (!pending?.externalAuthId) {
        throw new NotFoundException('No pending account deletion');
      }

      for (const table of [
        invitations,
        projectInvitations,
        moduleInvitations,
        taskInvitations,
        noteInvitations,
      ]) {
        await tx
          .delete(table)
          .where(sql`lower(${table.email}) = lower(${pending.email})`);
      }
      const [removed] = await tx
        .delete(users)
        .where(matchesPending)
        .returning({ id: users.id });
      if (!removed) throw new NotFoundException('Pending user not found');
      await this.supabaseAdmin.deleteUser(pending.externalAuthId);
    });
  }
}
