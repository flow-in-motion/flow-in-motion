import { drizzle } from 'drizzle-orm/pg-proxy';
import type { DrizzleService } from '../db/drizzle.service';
import { ModuleInvitationsRepository } from '../modules/module-invitations/repositories/module-invitations.repository';
import { NoteInvitationsRepository } from '../modules/note-invitations/repositories/note-invitations.repository';
import { ProjectInvitationsRepository } from '../modules/project-invitations/repositories/project-invitations.repository';

describe('Invitation revocation', () => {
  it.each([
    ['note', NoteInvitationsRepository],
    ['project', ProjectInvitationsRepository],
    ['module', ModuleInvitationsRepository],
  ] as const)(
    'deletes only draft and pending %s invitations in one statement',
    async (kind, Repository) => {
      const statements: { sql: string; params: unknown[] }[] = [];
      const db = drizzle((sql, params) => {
        statements.push({ sql, params });
        return Promise.resolve({ rows: [] });
      });
      const repository = new Repository({ db } as unknown as DrizzleService);

      await expect(
        repository.deleteUnaccepted('target-id', 'invitation-id'),
      ).resolves.toBeUndefined();

      const table = `"${kind}_invitations"`;
      expect(statements).toEqual([
        {
          sql: expect.stringContaining(
            `delete from ${table} where (${table}."id" = $1 and ${table}."${kind}_id" = $2 and ${table}."status" in ($3, $4)) returning `,
          ),
          params: ['invitation-id', 'target-id', 'draft', 'pending'],
        },
      ]);
    },
  );
});
