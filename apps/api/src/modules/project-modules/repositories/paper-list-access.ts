import {
  moduleCollaborators,
  modules,
  projects,
} from '@research-tracker/migrations';
import { and, eq, exists, isNull, or } from 'drizzle-orm';
import type { DrizzleService } from '../../../db/drizzle.service';

/** Explicit paper members, parent-project owners, and standalone paper creators. */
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
    and(isNull(modules.projectId), eq(modules.createdBy, callerUserId)),
  );
}
