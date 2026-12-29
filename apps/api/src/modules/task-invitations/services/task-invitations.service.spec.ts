import {
  ConflictException,
  ForbiddenException,
  GoneException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TaskInvitationsService } from './task-invitations.service';
import { TaskInvitationsRepository } from '../repositories/task-invitations.repository';
import { TaskMembersRepository } from '../../task-members/repositories/task-members.repository';
import { TasksRepository } from '../../tasks/repositories/tasks.repository';
import { DrizzleService } from '../../../db/drizzle.service';
import { isEmailAlreadyOnEntity } from '../../../common/collaborator-email-check';

jest.mock('../../../common/collaborator-email-check', () => ({
  ...jest.requireActual<
    typeof import('../../../common/collaborator-email-check')
  >('../../../common/collaborator-email-check'),
  isEmailAlreadyOnEntity: jest.fn(),
}));

const isEmailAlreadyOnEntityMock = isEmailAlreadyOnEntity as jest.Mock;

describe('TaskInvitationsService', () => {
  let service: TaskInvitationsService;
  let repository: {
    findByTask: jest.Mock;
    findByToken: jest.Mock;
    findById: jest.Mock;
    create: jest.Mock;
    markSent: jest.Mock;
    markAccepted: jest.Mock;
    deleteUnaccepted: jest.Mock;
  };
  let taskMembersRepository: { create: jest.Mock };
  let tasksRepository: { findByIdGlobal: jest.Mock };
  let drizzle: { db: { execute: jest.Mock } };
  let configService: { getOrThrow: jest.Mock };

  beforeEach(() => {
    isEmailAlreadyOnEntityMock.mockReset().mockResolvedValue(false);
    repository = {
      findByTask: jest.fn(),
      findByToken: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
      markSent: jest.fn(),
      markAccepted: jest.fn(),
      deleteUnaccepted: jest.fn(),
    };
    taskMembersRepository = { create: jest.fn() };
    tasksRepository = { findByIdGlobal: jest.fn() };
    drizzle = { db: { execute: jest.fn() } };
    configService = {
      getOrThrow: jest.fn((key: string) =>
        key === 'INVITATION_TOKEN_BYTES' ? '32' : '72',
      ),
    };

    service = new TaskInvitationsService(
      repository as unknown as TaskInvitationsRepository,
      configService as unknown as ConfigService,
      taskMembersRepository as unknown as TaskMembersRepository,
      tasksRepository as unknown as TasksRepository,
      drizzle as unknown as DrizzleService,
    );
  });

  describe('createDraft', () => {
    it('rejects an email that is already on the task', async () => {
      tasksRepository.findByIdGlobal.mockResolvedValue({
        id: 'task-1',
        tenantId: 'tenant-1',
      });
      isEmailAlreadyOnEntityMock.mockResolvedValue(true);

      await expect(
        service.createDraft('task-1', 'user-owner', {
          email: ' Collaborator@Example.com ',
          name: 'Jamie Collaborator',
        }),
      ).rejects.toThrow(ConflictException);

      expect(isEmailAlreadyOnEntityMock).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        'task-1',
        'collaborator@example.com',
      );
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('does not check for duplicates when only a name is given', async () => {
      tasksRepository.findByIdGlobal.mockResolvedValue({
        id: 'task-1',
        tenantId: 'tenant-1',
      });
      repository.create.mockResolvedValue({
        id: 'invite-2',
        taskId: 'task-1',
        email: null,
        name: 'Name Only',
        status: 'draft',
        token: null,
      });

      await service.createDraft('task-1', 'user-owner', { name: 'Name Only' });

      expect(isEmailAlreadyOnEntityMock).not.toHaveBeenCalled();
      expect(repository.create).toHaveBeenCalled();
    });

    it('creates a draft invitation without sending anything', async () => {
      tasksRepository.findByIdGlobal.mockResolvedValue({
        id: 'task-1',
        title: 'Draft literature review',
        tenantId: 'tenant-1',
      });
      repository.create.mockResolvedValue({
        id: 'invite-1',
        taskId: 'task-1',
        email: 'collaborator@example.com',
        name: 'Jamie Collaborator',
        affiliation: 'Example University',
        status: 'draft',
        token: null,
      });

      const result = await service.createDraft('task-1', 'user-owner', {
        email: 'Collaborator@Example.com',
        name: 'Jamie Collaborator',
        affiliation: 'Example University',
      });

      expect(repository.create).toHaveBeenCalledWith(
        expect.objectContaining({
          taskId: 'task-1',
          email: 'collaborator@example.com',
          name: 'Jamie Collaborator',
          affiliation: 'Example University',
          invitedBy: 'user-owner',
          status: 'draft',
        }),
      );
      expect(result).not.toHaveProperty('token');
    });

    it('throws when the task does not exist', async () => {
      tasksRepository.findByIdGlobal.mockResolvedValue(undefined);

      await expect(
        service.createDraft('missing-task', 'user-owner', {
          email: 'someone@example.com',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('send', () => {
    it('generates an acceptance token and marks the draft pending, without sending any email itself', async () => {
      repository.findById.mockResolvedValue({
        id: 'invite-1',
        taskId: 'task-1',
        email: 'collaborator@example.com',
        status: 'draft',
      });
      repository.markSent.mockResolvedValue({
        id: 'invite-1',
        taskId: 'task-1',
        email: 'collaborator@example.com',
        status: 'pending',
        token: 'hashed',
      });

      const result = await service.send('task-1', 'invite-1');

      expect(repository.markSent).toHaveBeenCalledWith(
        'invite-1',
        expect.objectContaining({
          token: expect.any(String),
          expiresAt: expect.any(Date),
        }),
      );
      expect(result.acceptanceToken).toEqual(expect.any(String));
      expect(result.invitation).not.toHaveProperty('token');
    });

    it('refuses to re-send an invitation that already went out', async () => {
      repository.findById.mockResolvedValue({
        id: 'invite-1',
        taskId: 'task-1',
        status: 'pending',
      });

      await expect(service.send('task-1', 'invite-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(repository.markSent).not.toHaveBeenCalled();
    });
  });

  describe('accept', () => {
    const pendingInvitation = {
      id: 'invite-1',
      taskId: 'task-1',
      email: 'collaborator@example.com',
      status: 'pending',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    };

    it('creates a task member and marks the invitation accepted', async () => {
      repository.findByToken.mockResolvedValue(pendingInvitation);
      drizzle.db.execute.mockResolvedValue({
        rows: [{ tenant_id: 'tenant-1' }],
      });
      repository.markAccepted.mockResolvedValue({
        ...pendingInvitation,
        status: 'accepted',
      });

      await service.accept('raw-token', 'user-2', 'collaborator@example.com');
      // Tenant lookup, then the check that the task is still shared.
      expect(drizzle.db.execute).toHaveBeenCalledTimes(2);

      expect(taskMembersRepository.create).toHaveBeenCalledWith({
        tenantId: 'tenant-1',
        taskId: 'task-1',
        userId: 'user-2',
      });
      expect(repository.markAccepted).toHaveBeenCalledWith('invite-1');
    });

    it('rejects when the task is no longer shared', async () => {
      repository.findByToken.mockResolvedValue(pendingInvitation);
      drizzle.db.execute
        .mockResolvedValueOnce({ rows: [{ tenant_id: 'tenant-1' }] })
        .mockResolvedValueOnce({ rows: [] });

      await expect(
        service.accept('raw-token', 'user-2', 'collaborator@example.com'),
      ).rejects.toBeInstanceOf(GoneException);
      expect(repository.markAccepted).not.toHaveBeenCalled();
    });

    it('fails the acceptance transaction if the pending invitation is gone', async () => {
      repository.findByToken.mockResolvedValue(pendingInvitation);
      drizzle.db.execute
        .mockResolvedValueOnce({ rows: [{ tenant_id: 'tenant-1' }] })
        .mockResolvedValueOnce({ rows: [{}] });
      repository.markAccepted.mockResolvedValue(undefined);

      await expect(
        service.accept('raw-token', 'user-2', 'collaborator@example.com'),
      ).rejects.toBeInstanceOf(GoneException);
      expect(taskMembersRepository.create).toHaveBeenCalledTimes(1);
      expect(repository.markAccepted).toHaveBeenCalledWith('invite-1');
    });

    it('rejects when the signed-in email does not match the invitation', async () => {
      repository.findByToken.mockResolvedValue(pendingInvitation);

      await expect(
        service.accept('raw-token', 'user-2', 'someone-else@example.com'),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(taskMembersRepository.create).not.toHaveBeenCalled();
    });

    it('rejects an expired invitation', async () => {
      repository.findByToken.mockResolvedValue({
        ...pendingInvitation,
        expiresAt: new Date(Date.now() - 60 * 60 * 1000),
      });

      await expect(
        service.accept('raw-token', 'user-2', 'collaborator@example.com'),
      ).rejects.toBeInstanceOf(GoneException);
    });

    it('rejects a draft invitation (no token was ever sent)', async () => {
      repository.findByToken.mockResolvedValue(undefined);

      await expect(
        service.accept('raw-token', 'user-2', 'collaborator@example.com'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('revoke', () => {
    it('deletes an unaccepted invitation', async () => {
      repository.deleteUnaccepted.mockResolvedValue({ id: 'invite-1' });

      await service.revoke('task-1', 'invite-1');

      expect(repository.deleteUnaccepted).toHaveBeenCalledWith(
        'task-1',
        'invite-1',
      );
    });

    it('throws when there is no unaccepted invitation to revoke', async () => {
      repository.deleteUnaccepted.mockResolvedValue(undefined);

      await expect(service.revoke('task-1', 'invite-1')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
