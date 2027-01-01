// apps/api/src/modules/note-members/repositories/note-members.repository.ts
import { Injectable } from '@nestjs/common';
import { noteMembers, notes, users } from '@research-tracker/migrations';
import { sharedNote } from '../../notes/repositories/shared-note';
import { and, eq, getTableColumns } from 'drizzle-orm';
import { DrizzleService } from '../../../db/drizzle.service';

@Injectable()
export class NoteMembersRepository {
  constructor(private readonly drizzle: DrizzleService) {}

  async findByNote(tenantId: string, noteId: string) {
    return this.drizzle.db
      .select({
        id: noteMembers.id,
        tenantId: noteMembers.tenantId,
        noteId: noteMembers.noteId,
        userId: noteMembers.userId,
        displayName: users.displayName,
        email: users.email,
        affiliation: users.institution,
        createdAt: noteMembers.createdAt,
      })
      .from(noteMembers)
      .innerJoin(users, eq(noteMembers.userId, users.id))
      .where(
        and(eq(noteMembers.tenantId, tenantId), eq(noteMembers.noteId, noteId)),
      );
  }

  async findByNoteAndUser(tenantId: string, noteId: string, userId: string) {
    const [row] = await this.drizzle.db
      .select(getTableColumns(noteMembers))
      .from(noteMembers)
      .innerJoin(
        notes,
        and(
          eq(notes.id, noteMembers.noteId),
          eq(notes.tenantId, noteMembers.tenantId),
          sharedNote(),
        ),
      )
      .where(
        and(
          eq(noteMembers.tenantId, tenantId),
          eq(noteMembers.noteId, noteId),
          eq(noteMembers.userId, userId),
        ),
      );
    return row;
  }

  async create(values: { tenantId: string; noteId: string; userId: string }) {
    const [row] = await this.drizzle.db
      .insert(noteMembers)
      .values(values)
      .returning();
    return row;
  }

  async deleteAllForNote(tenantId: string, noteId: string) {
    await this.drizzle.db
      .delete(noteMembers)
      .where(
        and(eq(noteMembers.tenantId, tenantId), eq(noteMembers.noteId, noteId)),
      );
  }

  async delete(tenantId: string, noteId: string, userId: string) {
    const [row] = await this.drizzle.db
      .delete(noteMembers)
      .where(
        and(
          eq(noteMembers.tenantId, tenantId),
          eq(noteMembers.noteId, noteId),
          eq(noteMembers.userId, userId),
        ),
      )
      .returning();
    return row;
  }
}
