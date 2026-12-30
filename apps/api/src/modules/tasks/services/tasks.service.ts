import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EnumRepository } from '../../enum/repositories/enum.repository';
import { ProjectModulesRepository } from '../../project-modules/repositories/project-modules.repository';
import { ProjectsRepository } from '../../projects/repositories/projects.repository';
import { TaskMembersRepository } from '../../task-members/repositories/task-members.repository';
import { TenantSequencesRepository } from '../../tenant-sequences/repositories/tenant-sequences.repository';
import type { TaskListOrderOptions } from '../dto/task-list-query.dto';
import { TaskTimeEntriesRepository } from '../repositories/task-time-entries.repository';
import { TasksRepository } from '../repositories/tasks.repository';
import {
  assertAllFits,
  listPageSize,
  buildPaginationMeta,
  paginationOffset,
} from '../../../common/pagination';

@Injectable()
export class TasksService {
  constructor(
    private readonly repository: TasksRepository,
    private readonly enumRepository: EnumRepository,
    private readonly sequences: TenantSequencesRepository,
    private readonly taskMembers: TaskMembersRepository,
    private readonly modulesRepository: ProjectModulesRepository,
    private readonly projectsRepository: ProjectsRepository,
    private readonly timeEntries: TaskTimeEntriesRepository,
  ) {}

  /**
   * A task links to at most one of a project or a module, never both
   * independently supplied. When moduleId is given, the project is derived
   * from the module itself (which may be null, for an independent module)
   * rather than trusted from the caller — this is what makes it possible to
   * link a task to an independent module in the first place.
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
   * A task is visible only to its creator or a task_members row for the
   * caller. A Private task's members are always empty (creation/update
   * clears them), and a Shared task always has its creator auto-inserted as
   * a member, so this single check correctly covers both visibility states.
   */
  private async canAccess(
    tenantId: string,
    task: { id: string; createdBy: string },
    callerUserId: string,
  ): Promise<boolean> {
    if (task.createdBy === callerUserId) return true;
    const membership = await this.taskMembers.findByTaskAndUser(
      tenantId,
      task.id,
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
    statuses?: string[],
    priorities?: string[],
    moduleId?: string,
    options?: TaskListOrderOptions,
  ) {
    const limit = listPageSize(pageSize);
    const requestedPage = pageSize === 'all' ? 1 : page;
    const offset = paginationOffset(requestedPage, limit);

    const {
      data: rows,
      totalItems,
      summary,
    } = await this.repository.findVisibleByTenant(
      tenantId,
      callerUserId,
      offset,
      limit,
      projectId,
      search,
      projectOnly,
      statuses,
      priorities,
      moduleId,
      options,
    );

    assertAllFits(pageSize, totalItems);

    const [displayRows, labels] = await Promise.all([
      this.withDisplayValues(rows),
      this.repository.findLinkedLabels(tenantId, callerUserId, rows),
    ]);
    const shaped = await this.withLoggedTime(displayRows, callerUserId);

    return {
      data: shaped.map((task) => {
        const paper = task.moduleId
          ? labels.papers.get(task.moduleId)
          : undefined;
        const projectTitle = task.projectId
          ? labels.projects.get(task.projectId)
          : undefined;
        return {
          ...task,
          linkedToLabel: task.moduleId
            ? (paper?.label ?? 'Unknown module')
            : task.projectId
              ? (projectTitle ?? 'Unknown project')
              : 'General',
          ...(paper?.title && paper.title !== paper.label
            ? { linkedPaperTitle: paper.title }
            : {}),
          ...(task.moduleId && projectTitle
            ? { linkedProjectTitle: projectTitle }
            : {}),
        };
      }),
      summary,
      meta: buildPaginationMeta(requestedPage, limit, totalItems),
    };
  }

  async findOne(tenantId: string, taskId: string, callerUserId: string) {
    const task = await this.repository.findById(tenantId, taskId);
    if (!task || !(await this.canAccess(tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }
    const [shaped] = await this.withLoggedTime(
      await this.withDisplayValues([task]),
      callerUserId,
    );
    const descriptionEntries = await this.repository.findDescriptionEntries(
      tenantId,
      taskId,
    );

    return { ...shaped, descriptionEntries };
  }

  /**
   * Tenant-agnostic: every task the caller can see (creator or explicit
   * task_members row), regardless of which workspace it lives in. Task
   * visibility was never meant to depend on workspace membership — being a
   * project collaborator doesn't grant task access either — so a task
   * shared with someone outside the owning tenant must still be reachable.
   */
  async listForCaller(callerUserId: string) {
    const [ownTasks, memberTaskIds] = await Promise.all([
      this.repository.findByCreator(callerUserId),
      this.taskMembers.findTaskIdsByUser(callerUserId),
    ]);
    const ownIds = new Set(ownTasks.map((task) => task.id));
    const extraIds = memberTaskIds.filter((id) => !ownIds.has(id));
    const memberTasks = await this.repository.findByIds(extraIds);
    return this.withLoggedTime(
      await this.withDisplayValues([...ownTasks, ...memberTasks]),
      callerUserId,
    );
  }

  /** Tenant-agnostic single-task fetch — see listForCaller. */
  async findOneForCaller(taskId: string, callerUserId: string) {
    const task = await this.repository.findByIdGlobal(taskId);
    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }
    const [shaped] = await this.withLoggedTime(
      await this.withDisplayValues([task]),
      callerUserId,
    );
    const descriptionEntries = await this.repository.findDescriptionEntries(
      task.tenantId,
      task.id,
    );

    return { ...shaped, descriptionEntries };
  }

  async create(
    tenantId: string,
    createdBy: string,
    input: {
      projectId?: string;
      moduleId?: string;
      title: string;
      description?: string;
      status?: string;
      priority?: string;
      visibility?: string;
      workingWith?: string;
      estimatedHours?: string;
      dueDate?: string;
    },
  ) {
    const visibilityValue = input.visibility ?? 'Private';
    if (visibilityValue === 'Private' && input.workingWith) {
      throw new BadRequestException(
        'A private task cannot have workingWith set',
      );
    }

    const [
      { projectId, moduleId },
      statusId,
      priorityId,
      visibilityId,
      displayId,
    ] = await Promise.all([
      this.resolveLinkage(tenantId, input),
      this.resolveEnum('task_status', input.status),
      this.resolveEnum('importance', input.priority),
      this.resolveEnum('visibility', visibilityValue),
      this.sequences.nextDisplayId(tenantId, 'task'),
    ]);

    const task = await this.repository.create({
      tenantId,
      projectId: projectId ?? undefined,
      moduleId: moduleId ?? undefined,
      createdBy,
      title: input.title,
      description: input.description,
      statusId,
      priorityId,
      visibilityId,
      workingWith: input.workingWith,
      estimatedHours: input.estimatedHours,
      dueDate: input.dueDate,
      displayId,
    });

    if (!task) {
      throw new NotFoundException('Failed to create task');
    }
    if (visibilityValue === 'Shared') {
      await this.taskMembers.create({
        tenantId,
        taskId: task.id,
        userId: createdBy,
      });
    }

    const [shaped] = await this.withDisplayValues([task]);
    const descriptionEntries = await this.repository.findDescriptionEntries(
      tenantId,
      task.id,
    );

    // A new task has no time logged yet.
    return {
      ...shaped,
      loggedSeconds: 0,
      myLoggedSeconds: 0,
      descriptionEntries,
    };
  }

  async update(
    tenantId: string,
    taskId: string,
    callerUserId: string,
    input: Partial<{
      title: string;
      description: string;
      status: string;
      priority: string;
      visibility: string;
      workingWith: string;
      estimatedHours: string | null;
      dueDate: string | null;
      projectId: string;
      moduleId: string;
    }>,
  ) {
    const existing = await this.findOne(tenantId, taskId, callerUserId);
    if (!existing) {
      throw new NotFoundException('Task not found');
    }

    const isCreator = existing.createdBy === callerUserId;
    if (
      !isCreator &&
      input.visibility !== undefined &&
      input.visibility !== existing.visibility
    ) {
      throw new ForbiddenException(
        'Only the task creator can change visibility',
      );
    }

    if (
      input.description !== undefined &&
      input.description !== existing.description
    ) {
      throw new BadRequestException(
        'Add new description content through the description entries endpoint',
      );
    }

    if (input.visibility === 'Private' && input.workingWith) {
      throw new BadRequestException(
        'A private task cannot have workingWith set',
      );
    }

    const hasLinkageInput =
      input.projectId !== undefined || input.moduleId !== undefined;
    // Older editors send the current linkage alongside ordinary edits. Keep
    // accepting those payloads without resolving or writing the parent link.
    const keepsLinkage = input.moduleId
      ? input.moduleId === existing.moduleId
      : !existing.moduleId &&
        (input.projectId ?? null) === (existing.projectId ?? null);
    if (hasLinkageInput && !keepsLinkage && !isCreator) {
      throw new ForbiddenException(
        'Only the task creator can change linked work',
      );
    }
    const [linkage, statusId, priorityId, visibilityId] = await Promise.all([
      hasLinkageInput && isCreator
        ? this.resolveLinkage(tenantId, input)
        : undefined,
      input.status ? this.resolveEnum('task_status', input.status) : undefined,
      input.priority
        ? this.resolveEnum('importance', input.priority)
        : undefined,
      isCreator && input.visibility
        ? this.resolveEnum('visibility', input.visibility)
        : undefined,
    ]);

    const task = await this.repository.update(tenantId, taskId, {
      title: input.title,
      statusId,
      priorityId,
      visibilityId,
      workingWith: input.visibility === 'Private' ? null : input.workingWith,
      estimatedHours: input.estimatedHours,
      dueDate: input.dueDate,
      projectId: linkage ? linkage.projectId : undefined,
      moduleId: linkage ? linkage.moduleId : undefined,
    });

    if (!task) {
      throw new NotFoundException('Task not found');
    }
    if (isCreator && input.visibility === 'Private') {
      await this.taskMembers.deleteAllForTask(tenantId, taskId);
    }

    const [shaped] = await this.withLoggedTime(
      await this.withDisplayValues([task]),
      callerUserId,
    );
    const descriptionEntries = await this.repository.findDescriptionEntries(
      tenantId,
      taskId,
    );

    return { ...shaped, descriptionEntries };
  }

  async appendDescriptionEntry(
    tenantId: string,
    taskId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    await this.findOne(tenantId, taskId, callerUserId);

    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Description content must not be empty');
    }

    const task = await this.repository.appendDescriptionEntry(
      tenantId,
      taskId,
      content,
    );

    if (!task) {
      throw new NotFoundException('Task not found');
    }

    return this.findOne(tenantId, taskId, callerUserId);
  }

  async appendDescriptionEntryForCaller(
    taskId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    const task = await this.repository.findByIdGlobal(taskId);

    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }

    return this.appendDescriptionEntry(
      task.tenantId,
      taskId,
      callerUserId,
      input,
    );
  }

  async updateDescriptionEntry(
    tenantId: string,
    taskId: string,
    entryId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    await this.findOne(tenantId, taskId, callerUserId);

    const content = input.content.trim();
    if (!content) {
      throw new BadRequestException('Description content must not be empty');
    }

    const task = await this.repository.updateDescriptionEntry(
      tenantId,
      taskId,
      entryId,
      content,
    );

    if (!task) {
      throw new NotFoundException('Task description entry not found');
    }

    return this.findOne(tenantId, taskId, callerUserId);
  }

  async deleteDescriptionEntry(
    tenantId: string,
    taskId: string,
    entryId: string,
    callerUserId: string,
  ) {
    await this.findOne(tenantId, taskId, callerUserId);

    const task = await this.repository.deleteDescriptionEntry(
      tenantId,
      taskId,
      entryId,
    );

    if (!task) {
      throw new NotFoundException('Task description entry not found');
    }

    return this.findOne(tenantId, taskId, callerUserId);
  }

  async updateDescriptionEntryForCaller(
    taskId: string,
    entryId: string,
    callerUserId: string,
    input: { content: string },
  ) {
    const task = await this.repository.findByIdGlobal(taskId);

    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }

    return this.updateDescriptionEntry(
      task.tenantId,
      taskId,
      entryId,
      callerUserId,
      input,
    );
  }

  async deleteDescriptionEntryForCaller(
    taskId: string,
    entryId: string,
    callerUserId: string,
  ) {
    const task = await this.repository.findByIdGlobal(taskId);

    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }

    return this.deleteDescriptionEntry(
      task.tenantId,
      taskId,
      entryId,
      callerUserId,
    );
  }

  async delete(tenantId: string, taskId: string, callerUserId: string) {
    const existing = await this.repository.findById(tenantId, taskId);
    if (!existing) {
      throw new NotFoundException('Task not found');
    }
    if (existing.createdBy !== callerUserId) {
      throw new ForbiddenException(
        'Only the task creator can delete this task',
      );
    }
    const task = await this.repository.delete(tenantId, taskId);
    if (!task) {
      throw new NotFoundException('Task not found');
    }
    return task;
  }

  /** Tenant-agnostic update — resolves the task's real tenant first, then
   * delegates to the normal (still access-checked) update flow. */
  async updateForCaller(
    taskId: string,
    callerUserId: string,
    input: Parameters<TasksService['update']>[3],
  ) {
    const task = await this.repository.findByIdGlobal(taskId);
    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }
    return this.update(task.tenantId, taskId, callerUserId, input);
  }

  /** Tenant-agnostic delete — see updateForCaller. */
  async deleteForCaller(taskId: string, callerUserId: string) {
    const task = await this.repository.findByIdGlobal(taskId);
    if (!task || !(await this.canAccess(task.tenantId, task, callerUserId))) {
      throw new NotFoundException('Task not found');
    }
    return this.delete(task.tenantId, taskId, callerUserId);
  }

  /**
   * Adds the time logged on each task: loggedSeconds (everyone) and
   * myLoggedSeconds (the caller). A timer stretch that is running right now
   * isn't included; the app adds it live.
   */
  private async withLoggedTime<T extends { id: string }>(
    rows: T[],
    callerUserId: string,
  ) {
    const totals = await this.timeEntries.totalsForTasks(
      rows.map((row) => row.id),
      callerUserId,
    );
    return rows.map((row) => ({
      ...row,
      loggedSeconds: totals.get(row.id)?.totalSeconds ?? 0,
      myLoggedSeconds: totals.get(row.id)?.mySeconds ?? 0,
    }));
  }

  private async withDisplayValues<
    T extends {
      statusId: string | null;
      priorityId: string | null;
      visibilityId: string | null;
    },
  >(rows: T[]) {
    const ids = rows
      .flatMap((r) => [r.statusId, r.priorityId, r.visibilityId])
      .filter((id): id is string => id !== null);

    const valuesById = await this.enumRepository.findValuesByIds(ids);

    return rows.map(({ statusId, priorityId, visibilityId, ...rest }) => ({
      ...rest,
      status: statusId ? (valuesById.get(statusId) ?? null) : null,
      priority: priorityId ? (valuesById.get(priorityId) ?? null) : null,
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
