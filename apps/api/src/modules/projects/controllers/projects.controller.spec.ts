import { ProjectsController } from './projects.controller';
import { ProjectsService } from '../services/projects.service';
import { UsersService } from '../../users/users.service';
import { ConfigService } from '@nestjs/config';

describe('ProjectsController', () => {
  let controller: ProjectsController;
  let projectsService: {
    listActive: jest.Mock;
    listPage: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    archive: jest.Mock;
  };
  let usersService: { findByExternalAuthId: jest.Mock };

  beforeEach(() => {
    projectsService = {
      listActive: jest.fn(),
      listPage: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
    };
    usersService = {
      findByExternalAuthId: jest.fn().mockResolvedValue({ id: 'user-1' }),
    };

    const configService = {
      get: jest.fn().mockReturnValue(20),
    };
    controller = new ProjectsController(
      projectsService as unknown as ProjectsService,
      usersService as unknown as UsersService,
      configService as unknown as ConfigService,
    );
  });

  const req = {
    user: { sub: 'supabase-user-1', accessToken: 'token-1' },
  } as any;

  describe('list', () => {
    it('resolves the caller and delegates to the service', async () => {
      const projects = {
        data: [{ id: 'p1' }],
        meta: { page: 1, pageSize: 20, totalItems: 1, totalPages: 1 },
      };
      projectsService.listActive.mockResolvedValue(projects);

      const result = await controller.list('tenant-1', req, { page: 1 });

      expect(projectsService.listActive).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        20,
        undefined,
      );
      expect(result).toBe(projects);
    });

    it('forwards an all-items project search to the service', async () => {
      projectsService.listActive.mockResolvedValue({ data: [] });

      await controller.list('tenant-1', req, {
        page: 3,
        pageSize: 'all',
        search: '  telco  ',
      });

      expect(projectsService.listActive).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        3,
        'all',
        'telco',
      );
    });
  });

  it('sorts, filters and includes shared projects only when sortBy is sent', async () => {
    const query = {
      page: 2,
      pageSize: 50,
      search: ' telco ',
      sortBy: 'papers' as const,
      statuses: ['Active'],
      includeShared: true,
    };
    await controller.list('tenant-1', req, query);

    expect(projectsService.listPage).toHaveBeenCalledWith(
      'tenant-1',
      'user-1',
      2,
      50,
      'telco',
      expect.objectContaining({
        sortBy: 'papers',
        statuses: ['Active'],
        includeShared: true,
      }),
    );
    expect(projectsService.listActive).not.toHaveBeenCalled();
  });

  describe('findOne', () => {
    it('resolves the caller and delegates to the service', async () => {
      projectsService.findOne.mockResolvedValue({ id: 'p1' });

      const result = await controller.findOne('tenant-1', 'p1', req);

      expect(projectsService.findOne).toHaveBeenCalledWith(
        'tenant-1',
        'p1',
        'user-1',
      );
      expect(result).toEqual({ id: 'p1' });
    });
  });

  describe('create', () => {
    it('resolves the caller and delegates to the service', async () => {
      projectsService.create.mockResolvedValue({ id: 'p1' });
      const dto = { title: 'New Project' };

      const result = await controller.create('tenant-1', req, dto);

      expect(usersService.findByExternalAuthId).toHaveBeenCalledWith(
        'supabase-user-1',
      );
      expect(projectsService.create).toHaveBeenCalledWith(
        'user-1',
        'tenant-1',
        dto,
      );
      expect(result).toEqual({ id: 'p1' });
    });
  });

  describe('update', () => {
    it('resolves the caller and delegates to the service', async () => {
      projectsService.update.mockResolvedValue({ id: 'p1', title: 'Updated' });
      const dto = { title: 'Updated' };

      const result = await controller.update('tenant-1', 'p1', req, dto);

      expect(projectsService.update).toHaveBeenCalledWith(
        'tenant-1',
        'p1',
        'user-1',
        dto,
      );
      expect(result).toEqual({ id: 'p1', title: 'Updated' });
    });
  });

  describe('archive', () => {
    it('resolves the caller and delegates to the service', async () => {
      projectsService.archive.mockResolvedValue({
        project: { id: 'p1' },
        warning: '14 days',
      });

      const result = await controller.archive('tenant-1', 'p1', req);

      expect(projectsService.archive).toHaveBeenCalledWith(
        'tenant-1',
        'p1',
        'user-1',
      );
      expect(result.warning).toBe('14 days');
    });
  });
});
