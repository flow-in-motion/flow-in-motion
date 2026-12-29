import { notes } from '@research-tracker/migrations';
import { sql } from 'drizzle-orm';

// Old membership rows must never grant access to a Private note.
export function sharedNote() {
  return sql`EXISTS (
    SELECT 1 FROM public."enum" e
    WHERE e.id = ${notes.visibilityId}
      AND e.category = 'visibility' AND e.value = 'Shared'
      AND e.tenant_id IS NULL AND e.project_id IS NULL AND e.module_id IS NULL
  )`;
}
