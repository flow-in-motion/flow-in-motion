import { ConflictException, GoneException } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { DrizzleService } from '../db/drizzle.service';
import { DUPLICATE_COLLABORATOR_MESSAGE } from './collaborator-email-check';

type InvitationKind = 'project' | 'module' | 'task' | 'note';

export async function completeInvitationAcceptance<T>(
  db: DrizzleService['db'],
  kind: InvitationKind,
  tokenHash: string,
  addMember: (tenantId: string) => Promise<unknown>,
  markAccepted: () => Promise<T | undefined>,
): Promise<T> {
  try {
    // The request interceptor runs these statements on one transaction.
    const target = await db.execute<{ tenant_id: string }>(sql`
      SELECT tenant_id, set_config('app.accepting_invitation_token', ${tokenHash}, true)
      FROM public.resolve_invitation_target(${kind}, ${tokenHash})
      WHERE tenant_id IS NOT NULL
    `);
    const tenantId = target.rows[0]?.tenant_id;
    if (!tenantId)
      throw new GoneException('This invitation is no longer available');

    await addMember(tenantId);
    const accepted = await markAccepted();
    if (!accepted)
      throw new GoneException('This invitation is no longer available');
    return accepted;
  } catch (error) {
    mapInvitationWriteError(error);
  }
}

export function mapInvitationWriteError(error: unknown): never {
  const failure = error as
    { code?: string; cause?: { code?: string } } | undefined;
  const code = failure?.code ?? failure?.cause?.code;
  // Denied by policy, or the sender's or recipient's account is being deleted.
  if (code === '42501' || code === '23514')
    throw new GoneException('This invitation is no longer available');
  if (code === '23505')
    throw new ConflictException(DUPLICATE_COLLABORATOR_MESSAGE);
  // Lock not available, or chosen as a deadlock victim. Both are retryable.
  if (code === '55P03' || code === '40P01')
    throw new ConflictException(
      'An invitation or account update is in progress. Try again.',
    );
  throw error;
}
