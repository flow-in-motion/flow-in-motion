// apps/api/src/modules/project-collaborators/services/project-collaborators.service.ts
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EnumRepository } from '../../enum/repositories/enum.repository';
import { ProjectsRepository } from '../../projects/repositories/projects.repository';
import { UsersService } from '../../users/users.service';
import { ProjectCollaboratorsRepository } from '../repositories/project-collaborators.repository';

@Injectable()
export class ProjectCollaboratorsService {
  constructor(
    private readonly repository: ProjectCollaboratorsRepository,
    private readonly projectsRepository: ProjectsRepository,
    private readonly enumRepository: EnumRepository,
    private readonly usersService: UsersService,
  ) {}

  /**
   * Only the project owner and existing collaborators can view the roster.
   */
  async list(tenantId: string, projectId: string, callerUserId: string) {
    const project = await this.projectsRepository.findById(tenantId, projectId);
    if (
      !project ||
      (project.userId !== callerUserId &&
        !(await this.repository.findByProjectAndUser(
          tenantId,
          projectId,
          callerUserId,
        )))
    ) {
      throw new NotFoundException('Project not found');
    }
    const rows = await this.repository.findByProject(tenantId, projectId);
    return this.withDisplayValues(rows);
  }

  async add(
    tenantId: string,
    projectId: string,
    userId: string,
    role: string,
    callerUserId: string,
  ) {
    await this.assertOwner(tenantId, projectId, callerUserId);

    const existing = await this.repository.findByProjectAndUser(
      tenantId,
      projectId,
      userId,
    );
    if (existing) {
      throw new ConflictException(
        'This user is already a collaborator on this project',
      );
    }

    const roleId = await this.resolveRole(role);

    const row = await this.repository.create({
      tenantId,
      projectId,
      userId,
      roleId,
    });
    if (!row) {
      throw new NotFoundException('Failed to add collaborator ');
    }
    const [shaped] = await this.withDisplayValues([row]);
    return shaped;
  }

  async updateRole(
    tenantId: string,
    projectId: string,
    userId: string,
    role: string,
    callerUserId: string,
  ) {
    await this.assertOwner(tenantId, projectId, callerUserId);
    if (userId === callerUserId && role !== 'Owner') {
      throw new ForbiddenException('The project owner role cannot be changed');
    }

    const roleId = await this.resolveRole(role);

    const row = await this.repository.updateRole(
      tenantId,
      projectId,
      userId,
      roleId,
    );
    if (!row) {
      throw new NotFoundException('Collaborator not found on this project');
    }
    const [shaped] = await this.withDisplayValues([row]);
    return shaped;
  }

  async remove(
    tenantId: string,
    projectId: string,
    userId: string,
    callerUserId: string,
  ) {
    await this.assertOwner(tenantId, projectId, callerUserId);
    if (userId === callerUserId) {
      throw new ForbiddenException('The project owner cannot be removed');
    }

    const row = await this.repository.delete(tenantId, projectId, userId);
    if (!row) {
      throw new NotFoundException('Collaborator not found on this project');
    }
    return row;
  }

  private async assertOwner(
    tenantId: string,
    projectId: string,
    callerUserId: string,
  ) {
    const project = await this.projectsRepository.findById(tenantId, projectId);
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    if (project.userId !== callerUserId) {
      throw new ForbiddenException(
        'Only the project owner can manage collaborators',
      );
    }
  }

  private async withDisplayValues<T extends { roleId: string; userId: string }>(
    rows: T[],
  ) {
    const roleIds = rows.map((r) => r.roleId);
    const [valuesById, users] = await Promise.all([
      this.enumRepository.findValuesByIds(roleIds),
      this.usersService.findSummariesByIds(rows.map((row) => row.userId)),
    ]);
    const usersById = new Map(users.map((user) => [user.id, user]));

    return rows.map(({ roleId, ...rest }) => ({
      ...rest,
      role: valuesById.get(roleId) ?? null,
      displayName: usersById.get(rest.userId)?.displayName ?? null,
      email: usersById.get(rest.userId)?.email ?? null,
      affiliation: usersById.get(rest.userId)?.affiliation ?? null,
    }));
  }

  private async resolveRole(role: string): Promise<string> {
    const match = await this.enumRepository.findByCategoryAndValue(
      'project_role',
      role,
    );
    if (!match) {
      throw new NotFoundException(`Unknown project role: "${role}"`);
    }
    return match.id;
  }
}
