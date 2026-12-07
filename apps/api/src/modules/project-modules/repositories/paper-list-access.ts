import {
  moduleCollaborators,
  modules,
  projects,
} from '@research-tracker/migrations';
import { and, eq, exists, or } from 'drizzle-orm';
import type { DrizzleService } from '../../../db/drizzle.service';

/** The papers list requires direct paper collaboration or parent ownership. */
export function paperListAccess(
  db: Pick<DrizzleService['db'], 'select'>,
  callerUserId: string,
) {
  return or(
    exists(
      db
        .select({ id: moduleCollaborators.id })
        .from(moduleCollaborators)
        .where(
          and(
            eq(moduleCollaborators.tenantId, modules.tenantId),
            eq(moduleCollaborators.moduleId, modules.id),
            eq(moduleCollaborators.userId, callerUserId),
          ),
        ),
    ),
    exists(
      db
        .select({ id: projects.id })
        .from(projects)
        .where(
          and(
            eq(projects.tenantId, modules.tenantId),
            eq(projects.id, modules.projectId),
            eq(projects.userId, callerUserId),
          ),
        ),
    ),
  );
}
