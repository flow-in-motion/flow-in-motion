import { ProjectModulesController } from './project-modules.controller';
import { ProjectModulesService } from '../services/project-modules.service';
import { UsersService } from '../../users/users.service';
import { ConfigService } from '@nestjs/config';
import { CreateModuleDto } from '../dto/create-module.dto';

describe('ProjectModulesController', () => {
  let controller: ProjectModulesController;
  let modulesService: {
    listActive: jest.Mock;
    findOne: jest.Mock;
    create: jest.Mock;
    update: jest.Mock;
    archive: jest.Mock;
    listVenueSuggestions: jest.Mock;
    listCurrentlyWithCollaborators: jest.Mock;
    archiveImpact: jest.Mock;
  };
  let usersService: { findByExternalAuthId: jest.Mock };
  let configService: {
    get: jest.Mock;
  };

  beforeEach(() => {
    modulesService = {
      listActive: jest.fn(),
      findOne: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      archive: jest.fn(),
      listVenueSuggestions: jest.fn(),
      listCurrentlyWithCollaborators: jest.fn(),
      archiveImpact: jest.fn(),
    };
    usersService = {
      findByExternalAuthId: jest.fn().mockResolvedValue({ id: 'user-1' }),
    };
    configService = {
      get: jest.fn().mockReturnValue(20),
    };

    controller = new ProjectModulesController(
      modulesService as unknown as ProjectModulesService,
      usersService as unknown as UsersService,
      configService as unknown as ConfigService,
    );
  });

  describe('listVenueSuggestions', () => {
    it('resolves the caller and returns their remembered venue names', async () => {
      modulesService.listVenueSuggestions.mockResolvedValue({
        journals: ['Nature'],
        conferences: ['ICML'],
      });

      await expect(
        controller.listVenueSuggestions('tenant-1', req),
      ).resolves.toEqual({ journals: ['Nature'], conferences: ['ICML'] });
      expect(modulesService.listVenueSuggestions).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
      );
    });
  });

  const req = {
    user: { sub: 'supabase-user-1', accessToken: 'token-1' },
  } as any;

  describe('list', () => {
    it('resolves the caller and delegates with pagination parameters', async () => {
      const response = {
        data: [{ id: 'm1' }],
        meta: {
          page: 2,
          pageSize: 20,
          totalItems: 21,
          totalPages: 2,
        },
      };

      modulesService.listActive.mockResolvedValue(response);

      const result = await controller.list('tenant-1', req, {
        page: 2,
        projectId: 'project-1',
      });

      expect(usersService.findByExternalAuthId).toHaveBeenCalledWith(
        'supabase-user-1',
      );

      expect(configService.get).toHaveBeenCalledWith('PAGE_SIZE', 20);

      expect(modulesService.listActive).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        2,
        20,
        'project-1',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      );

      expect(result).toBe(response);
    });

    it('forwards the requested paper sort and direction', async () => {
      modulesService.listActive.mockResolvedValue({ data: [] });

      await controller.list('tenant-1', req, {
        page: 1,
        sortBy: 'progress',
        sortDirection: 'asc',
      });

      expect(modulesService.listActive).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        20,
        undefined,
        undefined,
        'progress',
        'asc',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      );
    });

    it('forwards multiple paper statuses, stages and current holders', async () => {
      modulesService.listActive.mockResolvedValue({ data: [] });

      await controller.list('tenant-1', req, {
        page: 1,
        statuses: ['Complete', 'Stalled'],
        stages: ['Literature Review', 'Submitted, Under Review'],
        currentlyWithTypes: ['collaborator', 'journal'],
        currentlyWithUserIds: ['11111111-1111-4111-8111-111111111111'],
        currentlyWithInvitationIds: ['22222222-2222-4222-8222-222222222222'],
      });

      expect(modulesService.listActive).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        20,
        undefined,
        undefined,
        undefined,
        undefined,
        ['Complete', 'Stalled'],
        ['Literature Review', 'Submitted, Under Review'],
        ['collaborator', 'journal'],
        ['11111111-1111-4111-8111-111111111111'],
        ['22222222-2222-4222-8222-222222222222'],
        undefined,
        undefined,
      );
    });
    it('forwards the shared-papers opt-in', async () => {
      await controller.list('tenant-1', req, { includeShared: true });

      expect(modulesService.listActive.mock.calls[0]?.[14]).toBe(true);
    });
    it('forwards journal search only when requested', async () => {
      await controller.list('tenant-1', req, {
        search: 'Geriatric Nursing',
        searchJournals: true,
      });
      expect(modulesService.listActive.mock.calls[0]?.[13]).toBe(true);
      expect(modulesService.listActive.mock.calls[0]?.[5]).toBe(
        'Geriatric Nursing',
      );
    });
  });

  describe('listCurrentlyWithCollaborators', () => {
    it('resolves the caller and returns accessible paper holders', async () => {
      const collaborators = [
        {
          userId: 'user-2',
          displayName: 'Sam Coauthor',
          affiliation: 'Research Institute',
        },
      ];
      modulesService.listCurrentlyWithCollaborators.mockResolvedValue(
        collaborators,
      );

      await expect(
        controller.listCurrentlyWithCollaborators('tenant-1', req),
      ).resolves.toEqual(collaborators);
      expect(
        modulesService.listCurrentlyWithCollaborators,
      ).toHaveBeenCalledWith('tenant-1', 'user-1');
    });
  });

  describe('findOne', () => {
    it('resolves the caller and delegates to the service', async () => {
      modulesService.findOne.mockResolvedValue({ id: 'm1' });

      const result = await controller.findOne('tenant-1', 'm1', req);

      expect(modulesService.findOne).toHaveBeenCalledWith(
        'tenant-1',
        'm1',
        'user-1',
      );
      expect(result).toEqual({ id: 'm1' });
    });
  });

  describe('create', () => {
    it('resolves the caller and delegates to the service', async () => {
      modulesService.create.mockResolvedValue({ id: 'm1' });
      const dto: CreateModuleDto = {
        shortTitle: '...',
        title: '...',
        projectId: '11111111-1111-4111-8111-111111111111',
      };

      const result = await controller.create('tenant-1', req, dto);

      expect(modulesService.create).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        dto,
      );
      expect(result).toEqual({ id: 'm1' });
    });
  });

  describe('update', () => {
    it('resolves the caller and delegates to the service', async () => {
      modulesService.update.mockResolvedValue({ id: 'm1', title: 'Updated' });
      const dto = { title: 'Updated' };

      const result = await controller.update('tenant-1', 'm1', req, dto);

      expect(modulesService.update).toHaveBeenCalledWith(
        'tenant-1',
        'm1',
        'user-1',
        dto,
      );
      expect(result).toEqual({ id: 'm1', title: 'Updated' });
    });
  });

  describe('archive', () => {
    it('resolves the caller and delegates to the service', async () => {
      modulesService.archive.mockResolvedValue({
        module: { id: 'm1' },
        warning: '14 days',
      });

      const result = await controller.archive('tenant-1', 'm1', req);

      expect(modulesService.archive).toHaveBeenCalledWith(
        'tenant-1',
        'm1',
        'user-1',
      );
      expect(result.warning).toBe('14 days');
    });
  });

  it('returns archive impact for the authenticated caller', async () => {
    const impact = { tasks: 3, notes: 2 };
    modulesService.archiveImpact.mockResolvedValue(impact);

    const request = req as Parameters<
      ProjectModulesController['archiveImpact']
    >[2];

    await expect(
      controller.archiveImpact('tenant-1', 'module-1', request),
    ).resolves.toEqual(impact);

    expect(modulesService.archiveImpact).toHaveBeenCalledWith(
      'tenant-1',
      'module-1',
      'user-1',
    );
  });

  it.each(['archive_contents', 'move_contents'] as const)(
    'passes %s options to the archive service',
    async (mode) => {
      const input = {
        mode,
        ...(mode === 'move_contents'
          ? { destinationModuleId: 'module-2' }
          : {}),
      };
      const response = {
        module: { id: 'module-1' },
        warning: '14 days',
      };
      modulesService.archive.mockResolvedValue(response);

      const request = req as Parameters<
        ProjectModulesController['archiveWithOptions']
      >[2];

      await expect(
        controller.archiveWithOptions('tenant-1', 'module-1', request, input),
      ).resolves.toEqual(response);

      expect(modulesService.archive).toHaveBeenCalledWith(
        'tenant-1',
        'module-1',
        'user-1',
        input,
      );
    },
  );
});
