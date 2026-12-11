import { ConfigService } from '@nestjs/config';
import { ConferencesController } from './conferences.controller';
import { ConferencesService } from '../services/conferences.service';
import { UsersService } from '../../users/users.service';

describe('ConferencesController', () => {
  let controller: ConferencesController;

  let conferencesService: {
    list: jest.Mock;
    searchLinkOptions: jest.Mock;
  };

  let usersService: {
    findByExternalAuthId: jest.Mock;
  };

  let configService: {
    get: jest.Mock;
  };

  beforeEach(() => {
    conferencesService = {
      list: jest.fn(),
      searchLinkOptions: jest.fn(),
    };

    usersService = {
      findByExternalAuthId: jest.fn().mockResolvedValue({ id: 'user-1' }),
    };

    configService = {
      get: jest.fn().mockReturnValue(20),
    };

    controller = new ConferencesController(
      conferencesService as unknown as ConferencesService,
      usersService as unknown as UsersService,
      configService as unknown as ConfigService,
    );
  });

  const req = {
    user: {
      sub: 'supabase-user-1',
      accessToken: 'token-1',
    },
  } as unknown as Parameters<ConferencesController['list']>[1];

  describe('list', () => {
    it('honours pageSize on the sorted path', async () => {
      const options = { sortBy: 'intent', sortDirection: 'desc' } as const;
      await controller.list('tenant-1', req, { ...options, pageSize: 50 });
      expect(conferencesService.list).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        50,
        undefined,
        undefined,
        options,
      );
    });

    it.each([50, 'all'] as const)(
      'keeps configured PAGE_SIZE without sortBy when pageSize is %s',
      async (pageSize) => {
        configService.get.mockReturnValue(37);

        await controller.list('tenant-1', req, { page: 2, pageSize });

        expect(configService.get).toHaveBeenCalledWith('PAGE_SIZE', 20);
        expect(conferencesService.list).toHaveBeenCalledWith(
          'tenant-1',
          'user-1',
          2,
          37,
          undefined,
        );
      },
    );

    it('delegates with the caller and pagination parameters', async () => {
      const response = {
        data: [{ id: 'conference-1' }],
        meta: {
          page: 2,
          pageSize: 20,
          totalItems: 21,
          totalPages: 2,
        },
      };

      conferencesService.list.mockResolvedValue(response);

      const result = await controller.list('tenant-1', req, { page: 2 });

      expect(usersService.findByExternalAuthId).toHaveBeenCalledWith(
        'supabase-user-1',
      );

      expect(configService.get).toHaveBeenCalledWith('PAGE_SIZE', 20);

      expect(conferencesService.list).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        2,
        20,
        undefined,
      );

      expect(result).toBe(response);
    });

    it('forwards the local dashboard window', async () => {
      await controller.list('tenant-1', req, {
        page: 1,
        dashboardDate: '2026-11-30',
      });
      expect(conferencesService.list).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        20,
        undefined,
        '2026-11-30',
      );
    });
    it('passes a trimmed search term to the service', async () => {
      conferencesService.list.mockResolvedValue({ data: [], meta: {} });

      await controller.list('tenant-1', req, { page: 1, search: '  ICRA  ' });

      expect(conferencesService.list).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        1,
        20,
        'ICRA',
      );
    });
  });

  describe('searchLinkOptions', () => {
    it('delegates the server-wide link search to the conference service', async () => {
      conferencesService.searchLinkOptions.mockResolvedValue([
        { kind: 'paper', id: 'paper-21', label: 'Beyond page one' },
      ]);

      const result = await controller.searchLinkOptions('tenant-1', req, {
        search: 'Beyond',
      });

      expect(conferencesService.searchLinkOptions).toHaveBeenCalledWith(
        'tenant-1',
        'user-1',
        'Beyond',
      );
      expect(result).toEqual([
        { kind: 'paper', id: 'paper-21', label: 'Beyond page one' },
      ]);
    });
  });
});
