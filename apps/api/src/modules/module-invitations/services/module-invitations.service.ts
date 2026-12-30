import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'crypto';
import { sql } from 'drizzle-orm';
import { ModuleInvitationsRepository } from '../repositories/module-invitations.repository';
import { ModuleCollaboratorsRepository } from '../../module-collaborators/repositories/module-collaborators.repository';
import { EnumRepository } from '../../enum/repositories/enum.repository';
import { ProjectModulesRepository } from '../../project-modules/repositories/project-modules.repository';
import { DrizzleService } from '../../../db/drizzle.service';
import {
  completeInvitationAcceptance,
  mapInvitationWriteError,
} from '../../../common/invitation-acceptance';
import {
  DUPLICATE_COLLABORATOR_MESSAGE,
  isEmailAlreadyOnEntity,
} from '../../../common/collaborator-email-check';
import {
  moduleInvitations,
  moduleCollaborators,
  modules,
} from '@research-tracker/migrations';

function normaliseEmail(value: string) {
  return value.trim().toLowerCase();
}

function hashInvitationToken(rawToken: string) {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

@Injectable()
export class ModuleInvitationsService {
  constructor(
    private readonly repository: ModuleInvitationsRepository,
    private readonly configService: ConfigService,
    private readonly collaboratorsRepository: ModuleCollaboratorsRepository,
    private readonly enumRepository: EnumRepository,
    private readonly modulesRepository: ProjectModulesRepository,
    private readonly drizzle: DrizzleService,
  ) {}

  async list(moduleId: string) {
    return this.repository.findByModule(moduleId);
  }

  async createDraft(
    moduleId: string,
    invitedBy: string,
    input: { email?: string; name?: string; affiliation?: string },
  ) {
    const module = await this.modulesRepository.findByIdGlobal(moduleId);
    if (!module) {
      throw new NotFoundException('Module not found');
    }

    const email = input.email?.trim() ? normaliseEmail(input.email) : null;
    if (
      email &&
      (await isEmailAlreadyOnEntity(
        this.drizzle,
        {
          invitations: {
            table: moduleInvitations,
            entityId: moduleInvitations.moduleId,
            email: moduleInvitations.email,
            status: moduleInvitations.status,
          },
          members: {
            table: moduleCollaborators,
            entityId: moduleCollaborators.moduleId,
            userId: moduleCollaborators.userId,
          },
          owner: { table: modules, id: modules.id, userId: modules.createdBy },
        },
        moduleId,
        email,
      ))
    ) {
      throw new ConflictException(DUPLICATE_COLLABORATOR_MESSAGE);
    }

    const invitation = await this.repository
      .create({
        moduleId,
        email,
        name: input.name,
        affiliation: input.affiliation,
        role: 'Collaborator',
        invitedBy,
        status: 'draft',
      })
      .catch(mapInvitationWriteError);

    if (!invitation) {
      throw new ConflictException('Failed to create invitation');
    }

    const { token: _storedHash, ...safeInvitation } = invitation;
    return safeInvitation;
  }

  /**
   * Generates the acceptance token and marks the draft pending. No email is
   * sent server-side — the caller composes and sends it themselves (see the
   * frontend's mailto: link), using the returned acceptanceToken.
   */
  async send(moduleId: string, id: string) {
    const draft = await this.repository.findById(moduleId, id);
    if (!draft) {
      throw new NotFoundException('Invitation not found');
    }
    if (draft.status !== 'draft') {
      throw new ConflictException('This invitation has already been sent');
    }
    if (!draft.email) {
      throw new BadRequestException(
        'Add an email address for this collaborator before sending an invitation',
      );
    }

    const tokenBytes = Number(
      this.configService.getOrThrow<string>('INVITATION_TOKEN_BYTES'),
    );
    const ttlHours = Number(
      this.configService.getOrThrow<string>('INVITATION_TOKEN_TTL_HOURS'),
    );

    const rawToken = randomBytes(tokenBytes).toString('base64url');
    const tokenHash = hashInvitationToken(rawToken);
    const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

    const invitation = await this.repository
      .markSent(id, {
        token: tokenHash,
        expiresAt,
      })
      .catch(mapInvitationWriteError);
    if (!invitation) {
      throw new ConflictException('Failed to send invitation');
    }

    const { token: _storedHash, ...safeInvitation } = invitation;
    return {
      invitation: safeInvitation,
      acceptanceToken: rawToken,
    };
  }

  async preview(rawToken: string) {
    const tokenHash = hashInvitationToken(rawToken);
    const invitation = await this.repository.findByToken(tokenHash);
    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    const titleResult = await this.drizzle.db.execute(
      sql`SELECT title FROM public.resolve_invitation_target('module', ${tokenHash})`,
    );
    const moduleTitle =
      (titleResult.rows[0] as { title: string | null } | undefined)?.title ??
      null;
    if (moduleTitle === null) {
      throw new GoneException('This invitation is no longer available');
    }
    const { token: _hash, ...safeInvitation } = invitation;
    return { ...safeInvitation, moduleTitle };
  }

  async accept(rawToken: string, userId: string, userEmail: string) {
    const tokenHash = hashInvitationToken(rawToken);
    const invitation = await this.repository.findByToken(tokenHash);

    if (!invitation) {
      throw new NotFoundException('Invitation not found');
    }
    if (invitation.status !== 'pending') {
      throw new GoneException(
        'This invitation has already been used or revoked',
      );
    }
    if (!invitation.expiresAt || invitation.expiresAt.getTime() < Date.now()) {
      throw new GoneException('This invitation has expired');
    }
    if (
      !invitation.email ||
      normaliseEmail(invitation.email) !== normaliseEmail(userEmail)
    ) {
      throw new ForbiddenException(
        'Sign in with the email address that received this invitation',
      );
    }

    const roleId = await this.enumRepository.findByCategoryAndValue(
      'project_role',
      invitation.role,
    );
    if (!roleId) {
      throw new NotFoundException(`Unknown project role: "${invitation.role}"`);
    }

    return completeInvitationAcceptance(
      this.drizzle.db,
      'module',
      tokenHash,
      (tenantId) =>
        this.collaboratorsRepository.create({
          tenantId,
          moduleId: invitation.moduleId,
          userId,
          roleId: roleId.id,
        }),
      () => this.repository.markAccepted(invitation.id),
    );
  }

  async revoke(moduleId: string, id: string) {
    const row = await this.repository.deleteUnaccepted(moduleId, id);
    if (!row) {
      throw new NotFoundException('Invitation not found');
    }
    return row;
  }

  async listForEmail(email: string) {
    return this.repository.findByEmail(normaliseEmail(email));
  }

  async listForEmailWithTitles(email: string) {
    const invitations = await this.repository.findByEmail(
      normaliseEmail(email),
    );
    const moduleIds = invitations.map((i) => i.moduleId);

    const titleResult = await this.drizzle.db.execute(
      sql`SELECT module_id, title FROM find_module_titles_for_invitations(${moduleIds}::uuid[])`,
    );

    const titlesByModuleId = new Map(
      (titleResult.rows as { module_id: string; title: string | null }[]).map(
        (row) => [row.module_id, row.title],
      ),
    );

    return invitations.map(({ token: _token, ...rest }) => ({
      type: 'module' as const,
      ...rest,
      moduleTitle: titlesByModuleId.get(rest.moduleId) ?? null,
    }));
  }
}
