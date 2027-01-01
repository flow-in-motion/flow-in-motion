// apps/api/src/modules/note-members/services/note-members.service.ts
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EnumRepository } from '../../enum/repositories/enum.repository';
import { NotesRepository } from '../../notes/repositories/notes.repository';
import { NoteMembersRepository } from '../repositories/note-members.repository';

@Injectable()
export class NoteMembersService {
  constructor(
    private readonly repository: NoteMembersRepository,
    private readonly notesRepository: NotesRepository,
    private readonly enumRepository: EnumRepository,
  ) {}

  /**
   * The member list is itself only visible to someone who can already see
   * the note: its creator, or an existing member.
   */
  async list(tenantId: string, noteId: string, callerUserId: string) {
    const note = await this.notesRepository.findById(tenantId, noteId);
    if (!note) {
      throw new NotFoundException('Note not found');
    }
    const hasAccess =
      note.createdBy === callerUserId ||
      Boolean(
        await this.repository.findByNoteAndUser(tenantId, noteId, callerUserId),
      );
    if (!hasAccess) {
      throw new NotFoundException('Note not found');
    }
    return this.repository.findByNote(tenantId, noteId);
  }

  async add(
    tenantId: string,
    noteId: string,
    userId: string,
    callerUserId: string,
  ) {
    const note = await this.assertCreator(tenantId, noteId, callerUserId);
    const shared = await this.enumRepository.findByCategoryAndValue(
      'visibility',
      'Shared',
    );
    if (!shared || note.visibilityId !== shared.id) {
      throw new ConflictException('Share the note before adding members');
    }

    const existing = await this.repository.findByNoteAndUser(
      tenantId,
      noteId,
      userId,
    );
    if (existing) {
      throw new ConflictException('This user is already a member of this note');
    }
    return this.repository.create({ tenantId, noteId, userId });
  }

  async remove(
    tenantId: string,
    noteId: string,
    userId: string,
    callerUserId: string,
  ) {
    await this.assertCreator(tenantId, noteId, callerUserId);

    const row = await this.repository.delete(tenantId, noteId, userId);
    if (!row) {
      throw new NotFoundException('Member not found on this note');
    }
    return row;
  }

  private async assertCreator(
    tenantId: string,
    noteId: string,
    callerUserId: string,
  ) {
    const note = await this.notesRepository.findById(tenantId, noteId, true);
    if (!note) {
      throw new NotFoundException('Note not found');
    }
    if (note.createdBy !== callerUserId) {
      throw new ForbiddenException('Only the note creator can manage members');
    }
    return note;
  }
}
