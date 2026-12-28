import type { Server } from 'node:http';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import { JwtAuthGuard } from '../modules/auth/jwt-auth.guard';
import { EnumRepository } from '../modules/enum/repositories/enum.repository';
import { TenantMemberGuard } from '../modules/memberships/policies/tenant-member.guard';
import { NoteMembersController } from '../modules/note-members/controllers/note-members.controller';
import { NoteMembersRepository } from '../modules/note-members/repositories/note-members.repository';
import { NoteMembersService } from '../modules/note-members/services/note-members.service';
import { NotesRepository } from '../modules/notes/repositories/notes.repository';
import { ProjectCollaboratorsController } from '../modules/project-collaborators/controllers/project-collaborators.controller';
import { ProjectCollaboratorsRepository } from '../modules/project-collaborators/repositories/project-collaborators.repository';
import { ProjectCollaboratorsService } from '../modules/project-collaborators/services/project-collaborators.service';
import { ProjectsRepository } from '../modules/projects/repositories/projects.repository';
import { TaskMembersController } from '../modules/task-members/controllers/task-members.controller';
import { TaskMembersRepository } from '../modules/task-members/repositories/task-members.repository';
import { TaskMembersService } from '../modules/task-members/services/task-members.service';
import { TasksRepository } from '../modules/tasks/repositories/tasks.repository';
import { UsersService } from '../modules/users/users.service';

describe('Collaborator authorization at the HTTP boundary', () => {
  let app: INestApplication<Server>;
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const resourceId = '22222222-2222-4222-8222-222222222222';
  const ownerId = '33333333-3333-4333-8333-333333333333';
  const memberId = '44444444-4444-4444-8444-444444444444';
  const newUserId = '55555555-5555-4555-8555-555555555555';
  const base = `/api/v1/tenant/${tenantId}`;
  const projectPath = `${base}/projects/${resourceId}/collaborators`;
  const taskPath = `${base}/tasks/${resourceId}/members`;
  const notePath = `${base}/notes/${resourceId}/members`;
  const candidate = { userId: newUserId, roleId: 'collaborator' };
  const existing = { userId: memberId, roleId: 'owner' };
  const findByUser = jest.fn(
    (_tenantId: string, _resourceId: string, userId: string) =>
      userId === memberId ? existing : undefined,
  );
  const roster = {
    create: jest.fn().mockResolvedValue(candidate),
    updateRole: jest.fn().mockResolvedValue(candidate),
    delete: jest.fn().mockResolvedValue(existing),
  };
  const findById = jest.fn();

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [
        ProjectCollaboratorsController,
        TaskMembersController,
        NoteMembersController,
      ],
      providers: [
        ProjectCollaboratorsService,
        TaskMembersService,
        NoteMembersService,
        {
          provide: ProjectCollaboratorsRepository,
          useValue: {
            ...roster,
            findByProjectAndUser: findByUser,
            findByProject: jest.fn().mockResolvedValue([existing]),
          },
        },
        {
          provide: TaskMembersRepository,
          useValue: {
            ...roster,
            findByTaskAndUser: findByUser,
            findByTask: jest.fn().mockResolvedValue([existing]),
          },
        },
        {
          provide: NoteMembersRepository,
          useValue: {
            ...roster,
            findByNoteAndUser: findByUser,
            findByNote: jest.fn().mockResolvedValue([existing]),
          },
        },
        ...[ProjectsRepository, TasksRepository, NotesRepository].map(
          (provide) => ({ provide, useValue: { findById } }),
        ),
        {
          provide: EnumRepository,
          useValue: {
            findByCategoryAndValue: (_category: string, value: string) => ({
              id: value.toLowerCase(),
            }),
            findValuesByIds: () => new Map([['owner', 'Owner']]),
          },
        },
        {
          provide: UsersService,
          useValue: {
            findByExternalAuthId: (id: string) => ({ id }),
            findSummariesByIds: () => [],
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          const req = context
            .switchToHttp()
            .getRequest<Request & { user?: { sub: string } }>();
          const sub = req.get('x-test-user');
          if (!sub) return false;
          req.user = { sub };
          return true;
        },
      })
      .overrideGuard(TenantMemberGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    findById.mockResolvedValue({
      userId: ownerId,
      createdBy: ownerId,
      visibilityId: 'shared',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  describe.each([
    ['project', projectPath, { userId: newUserId, role: 'Collaborator' }],
    ['task', taskPath, { userId: newUserId }],
    ['note', notePath, { userId: newUserId }],
  ] as const)('%s roster', (_, route, body) => {
    it('allows members to read the roster while enforcing owner-only writes', async () => {
      const http = request(app.getHttpServer());
      await http.get(route).set('x-test-user', memberId).expect(200);
      await http
        .post(route)
        .set('x-test-user', memberId)
        .send(body)
        .expect(403);
      await http
        .delete(`${route}/${memberId}`)
        .set('x-test-user', memberId)
        .expect(403);
      expect(roster.create).not.toHaveBeenCalled();
      expect(roster.delete).not.toHaveBeenCalled();
    });

    it('allows the resource owner to add and remove collaborators', async () => {
      const http = request(app.getHttpServer());
      await http.post(route).set('x-test-user', ownerId).send(body).expect(201);
      await http
        .delete(`${route}/${memberId}`)
        .set('x-test-user', ownerId)
        .expect(200);
      expect(roster.create).toHaveBeenCalledWith(
        expect.objectContaining({ tenantId, userId: newUserId }),
      );
      expect(roster.delete).toHaveBeenCalledWith(
        tenantId,
        resourceId,
        memberId,
      );
    });
  });

  it('uses the actual project owner for role management', async () => {
    const http = request(app.getHttpServer());
    const roleRoute = `${projectPath}/${memberId}`;
    const body = { role: 'Supervisor' };
    await http
      .patch(roleRoute)
      .set('x-test-user', memberId)
      .send(body)
      .expect(403);
    expect(roster.updateRole).not.toHaveBeenCalled();

    await http
      .patch(roleRoute)
      .set('x-test-user', ownerId)
      .send(body)
      .expect(200);
    expect(roster.updateRole).toHaveBeenCalledWith(
      tenantId,
      resourceId,
      memberId,
      'supervisor',
    );
  });

  it('preserves the project owner roster entry', async () => {
    const http = request(app.getHttpServer());
    const ownerRoute = `${projectPath}/${ownerId}`;
    await http
      .patch(ownerRoute)
      .set('x-test-user', ownerId)
      .send({ role: 'Supervisor' })
      .expect(403);
    await http.delete(ownerRoute).set('x-test-user', ownerId).expect(403);
    expect(roster.updateRole).not.toHaveBeenCalled();
    expect(roster.delete).not.toHaveBeenCalled();
  });

  it.each([taskPath, notePath])(
    'refuses to add members to a private resource at %s',
    async (route) => {
      findById.mockResolvedValue({
        createdBy: ownerId,
        visibilityId: 'private',
      });
      await request(app.getHttpServer())
        .post(route)
        .set('x-test-user', ownerId)
        .send({ userId: newUserId })
        .expect(409);
      expect(roster.create).not.toHaveBeenCalled();
    },
  );
});
