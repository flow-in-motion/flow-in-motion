import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EnumRepository } from '../../enum/repositories/enum.repository';
import { NoteMembersRepository } from '../../note-members/repositories/note-members.repository';
import { ProjectModulesRepository } from '../../project-modules/repositories/project-modules.repository';
import { ProjectsRepository } from '../../projects/repositories/projects.repository';
import { TenantSequencesRepository } from '../../tenant-sequences/repositories/tenant-sequences.repository';
import { NotesRepository } from '../repositories/notes.repository';
import {
  assertAllFits,
  listPageSize,
  buildPaginationMeta,
  paginationOffset,
} from '../../../common/pagination';

@Injectable()
export class NotesService {
  constructor(
    private readonly repository: NotesRepository,
    private readonly enumRepository: EnumRepository,
    private readonly sequences: TenantSequencesRepository,
    private readonly noteMembers: NoteMembersRepository,
    private readonly modulesRepository: ProjectModulesRepository,
    private readonly projectsRepository: ProjectsRepository,
  ) {}

  /**
   * A note links to at most one of a project or a module, never both
   * independently supplied. When moduleId is given, the project is derived
   * from the module itself (which may be null, for an independent module)
   * rather than trusted from the caller — this is what makes it possible to
   * link a note to an independent module in the first place.
   */
  private async resolveLinkage(
    tenantId: string,
    input: { projectId?: string; moduleId?: string },
  ): Promise<{ projectId: string | null; moduleId: string | null }> {
    if (input.moduleId) {
      const module = await this.modulesRepository.findById(
        tenantId,
        input.moduleId,
      );
      if (!module) {
        throw new BadRequestException('Unknown moduleId');
      }
      return { projectId: module.projectId, moduleId: module.id };
    }
    if (input.projectId) {
      const project = await this.projectsRepository.findById(
        tenantId,
        input.projectId,
      );
      if (!project) {
        throw new BadRequestException('Unknown or archived projectId');
      }
    }
    return { projectId: input.projectId ?? null, moduleId: null };
  }

  /**
   * A note is visible only to its creator or a note_members row for the
   * caller. A Private note's members are always empty (creation/update
   * clears them), and a Shared note always has its creator auto-inserted as
   * a member, so this single check correctly covers both visibility states.
   */
  private async canAccess(
    tenantId: string,
    note: { id: string; createdBy: string },
    callerUserId: string,
  ): Promise<boolean> {
    if (note.createdBy === callerUserId) return true;
    const membership = await this.noteMembers.findByNoteAndUser(
      tenantId,
      note.id,
      callerUserId,
    );
    return Boolean(membership);
  }

  async list(
    tenantId: string,
    callerUserId: string,
    page: number,
    pageSize: number | 'all',
    projectId?: string,
    search?: string,
    projectOnly = false,
    moduleId?: string,
  ) {
    const limit = listPageSize(pageSize);
    const requestedPage = pageSize === 'all' ? 1 : page;
    const offset = paginationOffset(requestedPage, limit);

    const { data, totalItems } = await this.repository.findVisibleByTenant(
      tenantId,
      callerUserId,
      offset,
      limit,
      projectId,
      search,
      projectOnly,
      moduleId,
    );

    assertAllFits(pageSize, totalItems);

    const notesWithDisplayValues = await this.withDisplayValues(data);

    return {
      data: notesWithDisplayValues,
      meta: buildPaginationMeta(requestedPage, limit, totalItems),
    };
  }

  async findOne(tenantId: string, noteId: string, callerUserId: string) {
    const note = await this.repository.findById(tenantId, noteId);
    if (!note || !(await this.canAccess(tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }
    const [shaped] = await this.withDisplayValues([note]);
    const entries = await this.repository.findEntriesByNote(tenantId, noteId);

    return { ...shaped, entries };
  }

  /**
   * Tenant-agnostic: every note the caller can see (creator or explicit
   * note_members row), regardless of which workspace it lives in — mirrors
   * TasksService.listForCaller.
   */
  async listForCaller(callerUserId: string) {
    const [ownNotes, memberNoteIds] = await Promise.all([
      this.repository.findByCreator(callerUserId),
      this.noteMembers.findNoteIdsByUser(callerUserId),
    ]);
    const ownIds = new Set(ownNotes.map((note) => note.id));
    const extraIds = memberNoteIds.filter((id) => !ownIds.has(id));
    const memberNotes = await this.repository.findByIds(extraIds);
    return this.withDisplayValues([...ownNotes, ...memberNotes]);
  }

  /** Tenant-agnostic single-note fetch — see listForCaller. */
  async findOneForCaller(noteId: string, callerUserId: string) {
    const note = await this.repository.findByIdGlobal(noteId);
    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }
    const [shaped] = await this.withDisplayValues([note]);
    const entries = await this.repository.findEntriesByNote(
      note.tenantId,
      note.id,
    );

    return { ...shaped, entries };
  }

  async create(
    tenantId: string,
    createdBy: string,
    input: {
      title: string;
      content?: string;
      projectId?: string;
      moduleId?: string;
      visibility?: string;
      followUpDate?: string;
    },
  ) {
    const visibilityValue = input.visibility ?? 'Private';

    const [{ projectId, moduleId }, visibilityId, displayId] =
      await Promise.all([
        this.resolveLinkage(tenantId, input),
        this.resolveEnum('visibility', visibilityValue),
        this.sequences.nextDisplayId(tenantId, 'note'),
      ]);

    const note = await this.repository.create({
      tenantId,
      projectId: projectId ?? undefined,
      moduleId: moduleId ?? undefined,
      createdBy,
      title: input.title,
      content: input.content,
      visibilityId,
      displayId,
      followUpDate: input.followUpDate,
    });

    if (!note) {
      throw new NotFoundException('Failed to create note');
    }

    if (visibilityValue === 'Shared') {
      await this.noteMembers.create({
        tenantId,
        noteId: note.id,
        userId: createdBy,
      });
    }

    return this.findOne(tenantId, note.id, createdBy);
  }

  async update(
    tenantId: string,
    noteId: string,
    callerUserId: string,
    input: Partial<{
      title: string;
      content: string;
      visibility: string;
      projectId: string;
      moduleId: string;
      followUpDate: string | null;
      modulePinned: boolean;
      pinned: boolean;
    }>,
  ) {
    const existing = await this.findOne(tenantId, noteId, callerUserId);
    if (!existing) {
      throw new NotFoundException('Note not found');
    }

    const isCreator = existing.createdBy === callerUserId;
    if (
      !isCreator &&
      input.visibility !== undefined &&
      input.visibility !== existing.visibility
    ) {
      throw new ForbiddenException(
        'Only the note creator can change visibility',
      );
    }

    if (input.content !== undefined && input.content !== existing.content) {
      throw new BadRequestException(
        'Use Add update to add dated content to this note',
      );
    }

    const changesLinkage =
      input.projectId !== undefined || input.moduleId !== undefined;
    const [linkage, visibilityId] = await Promise.all([
      changesLinkage ? this.resolveLinkage(tenantId, input) : undefined,
      isCreator && input.visibility
        ? this.resolveEnum('visibility', input.visibility)
        : undefined,
    ]);

    const nextModuleId = linkage ? linkage.moduleId : existing.moduleId;

    const changesPaper =
      linkage !== undefined &&
      (linkage.moduleId ?? null) !== (existing.moduleId ?? null);

    if (input.modulePinned === true && !nextModuleId) {
      throw new BadRequestException(
        'Only notes linked to a paper can be pinned',
      );
    }

    const modulePinned = changesPaper ? false : input.modulePinned;
    const note = await this.repository.update(tenantId, noteId, {
      title: input.title,
      visibilityId,
      projectId: linkage ? linkage.projectId : undefined,
      moduleId: linkage ? linkage.moduleId : undefined,
      followUpDate: input.followUpDate,
      modulePinned,
      pinned: input.pinned,
    });

    if (!note) {
      throw new NotFoundException('Note not found');
    }

    if (isCreator && input.visibility === 'Private') {
      await this.noteMembers.deleteAllForNote(tenantId, noteId);
    }
    if (input.content !== undefined && input.content !== existing.content) {
      throw new BadRequestException(
        'Use Add update to add dated content to this note',
      );
    }
    return this.findOne(tenantId, noteId, callerUserId);
  }

  /** Tenant-agnostic update — resolves the note's real tenant first, then
   * delegates to the normal (still access-checked) update flow. */
  async updateForCaller(
    noteId: string,
    callerUserId: string,
    input: Parameters<NotesService['update']>[3],
  ) {
    const note = await this.repository.findByIdGlobal(noteId);
    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }
    return this.update(note.tenantId, noteId, callerUserId, input);
  }

  async appendEntry(
    tenantId: string,
    noteId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    await this.findOne(tenantId, noteId, callerUserId);

    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Note update content must not be empty');
    }

    const note = await this.repository.appendEntry(tenantId, noteId, content);

    if (!note) {
      throw new NotFoundException('Note not found');
    }

    return this.findOne(tenantId, noteId, callerUserId);
  }

  async appendEntryForCaller(
    noteId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    const note = await this.repository.findByIdGlobal(noteId);

    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }

    return this.appendEntry(note.tenantId, noteId, callerUserId, input);
  }

  async updateEntry(
    tenantId: string,
    noteId: string,
    entryId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    await this.findOne(tenantId, noteId, callerUserId);

    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Note entry content must not be empty');
    }

    const note = await this.repository.updateEntry(
      tenantId,
      noteId,
      entryId,
      content,
    );

    if (!note) {
      throw new NotFoundException('Note entry not found');
    }

    return this.findOne(tenantId, noteId, callerUserId);
  }

  async deleteEntry(
    tenantId: string,
    noteId: string,
    entryId: string,
    callerUserId: string,
  ) {
    await this.findOne(tenantId, noteId, callerUserId);

    const note = await this.repository.deleteEntry(tenantId, noteId, entryId);

    if (!note) {
      throw new NotFoundException('Note entry not found');
    }

    return this.findOne(tenantId, noteId, callerUserId);
  }

  async updateEntryForCaller(
    noteId: string,
    entryId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    const note = await this.repository.findByIdGlobal(noteId);

    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }

    return this.updateEntry(
      note.tenantId,
      noteId,
      entryId,
      callerUserId,
      input,
    );
  }

  async deleteEntryForCaller(
    noteId: string,
    entryId: string,
    callerUserId: string,
  ) {
    const note = await this.repository.findByIdGlobal(noteId);

    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }

    return this.deleteEntry(note.tenantId, noteId, entryId, callerUserId);
  }

  async delete(tenantId: string, noteId: string, callerUserId: string) {
    const existing = await this.repository.findById(tenantId, noteId);
    if (!existing) {
      throw new NotFoundException('Note not found');
    }
    if (existing.createdBy !== callerUserId) {
      throw new ForbiddenException(
        'Only the note creator can delete this note',
      );
    }
    const note = await this.repository.delete(tenantId, noteId);
    if (!note) {
      throw new NotFoundException('Note not found');
    }
    const [shaped] = await this.withDisplayValues([note]);
    return shaped;
  }

  /** Tenant-agnostic delete — see updateForCaller. */
  async deleteForCaller(noteId: string, callerUserId: string) {
    const note = await this.repository.findByIdGlobal(noteId);
    if (!note || !(await this.canAccess(note.tenantId, note, callerUserId))) {
      throw new NotFoundException('Note not found');
    }
    return this.delete(note.tenantId, noteId, callerUserId);
  }

  private async withDisplayValues<T extends { visibilityId: string | null }>(
    rows: T[],
  ) {
    const visibilityIds = rows
      .map((r) => r.visibilityId)
      .filter((id): id is string => id !== null);
    const valuesById = await this.enumRepository.findValuesByIds(visibilityIds);

    return rows.map(({ visibilityId, ...rest }) => ({
      ...rest,
      visibility: visibilityId ? (valuesById.get(visibilityId) ?? null) : null,
    }));
  }

  private async resolveEnum(
    category: string,
    value?: string,
  ): Promise<string | undefined> {
    if (!value) return undefined;
    const match = await this.enumRepository.findByCategoryAndValue(
      category,
      value,
    );
    if (!match) {
      throw new NotFoundException(`Unknown ${category} value: "${value}"`);
    }
    return match.id;
  }
}
