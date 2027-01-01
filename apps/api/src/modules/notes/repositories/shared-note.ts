import { noteMembers, notes } from '@research-tracker/migrations';
import { and, eq, exists, or, sql } from 'drizzle-orm';
import type { DrizzleService } from '../../../db/drizzle.service';

// Old membership rows must never grant access to a Private note.
export function sharedNote() {
  return sql`EXISTS (
    SELECT 1 FROM public."enum" e
    WHERE e.id = ${notes.visibilityId}
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
  )`;
}

/** Notes the caller created, or is a member of while the note stays Shared. */
export function noteVisibleTo(
  db: Pick<DrizzleService['db'], 'select'>,
  userId: string,
) {
  return or(
    eq(notes.createdBy, userId),
    and(
      sharedNote(),
      exists(
        db
          .select({ id: noteMembers.id })
          .from(noteMembers)
          .where(
            and(
              eq(noteMembers.tenantId, notes.tenantId),
              eq(noteMembers.noteId, notes.id),
              eq(noteMembers.userId, userId),
            ),
          ),
      ),
    ),
  );
}
