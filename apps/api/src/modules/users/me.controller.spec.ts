import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { AccountDeletionService } from './account-deletion.service';
import { MeController } from './me.controller';
import { UsersService } from './users.service';

describe('MeController', () => {
  let controller: MeController;
  let usersService: {
    findOrProvisionFromPrincipal: jest.Mock;
    findByExternalAuthId: jest.Mock;
    updateProfile: jest.Mock;
  };
  let accountDeletion: { deleteAccount: jest.Mock };

  beforeEach(async () => {
    usersService = {
      findOrProvisionFromPrincipal: jest.fn(),
      findByExternalAuthId: jest.fn(),
      updateProfile: jest.fn(),
    };
    accountDeletion = { deleteAccount: jest.fn() };

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [MeController],
      providers: [
        { provide: UsersService, useValue: usersService },
        { provide: AccountDeletionService, useValue: accountDeletion },
      ],
    }).compile();

    controller = moduleRef.get<MeController>(MeController);
  });

  describe('getMe', () => {
    it('returns the mapped user profile for an existing user', async () => {
      usersService.findOrProvisionFromPrincipal.mockResolvedValue({
        id: 'user-uuid-1',
        email: 'real@example.com',
        displayName: 'Real User',
        jobTitle: 'Research Fellow',
        institution: 'Research University',
        department: 'Medical Sciences',
        phone: null,
        researchInterests: null,
        status: 'active',
        externalAuthId: 'supabase-user-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const req = {
        user: { sub: 'supabase-user-1' },
      } as Parameters<MeController['getMe']>[0];
      const result = await controller.getMe(req);

      expect(usersService.findOrProvisionFromPrincipal).toHaveBeenCalledWith(
        req.user,
      );
      expect(result).toEqual({
        id: 'user-uuid-1',
        email: 'real@example.com',
        displayName: 'Real User',
        jobTitle: 'Research Fellow',
        institution: 'Research University',
        department: 'Medical Sciences',
        phone: null,
        researchInterests: null,
        status: 'active',
        profileComplete: true,
        missingProfileFields: [],
      });
    });

    it('provisions and returns a new user on first login', async () => {
      usersService.findOrProvisionFromPrincipal.mockResolvedValue({
        id: 'user-uuid-2',
        email: 'real2@example.com',
        displayName: 'New User',
        jobTitle: null,
        institution: null,
        department: null,
        phone: null,
        researchInterests: null,
        status: 'active',
        externalAuthId: 'supabase-user-2',
        createdAt: new Date(),
        updatedAt: new Date(),
      });

      const req = {
        user: { sub: 'supabase-user-2' },
      } as Parameters<MeController['getMe']>[0];
      const result = await controller.getMe(req);

      expect(result.email).toBe('real2@example.com');
      expect(result.displayName).toBe('New User');
      expect(result.profileComplete).toBe(false);
      expect(result.missingProfileFields).toEqual([
        'jobTitle',
        'institution',
        'department',
      ]);
    });

    it('throws NotFoundException when the user could not be found or provisioned', async () => {
      usersService.findOrProvisionFromPrincipal.mockResolvedValue(undefined);

      const req = {
        user: { sub: 'supabase-user-3' },
      } as Parameters<MeController['getMe']>[0];

      await expect(controller.getMe(req)).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateMe', () => {
    it('updates and returns a completed profile', async () => {
      usersService.findOrProvisionFromPrincipal.mockResolvedValue({
        id: 'user-uuid-1',
      });
      usersService.updateProfile.mockResolvedValue({
        id: 'user-uuid-1',
        email: 'real@example.com',
        displayName: 'Dr Real User',
        jobTitle: 'Research Fellow',
        institution: 'Research University',
        department: 'Medical Sciences',
        phone: '+61 400 000 000',
        researchInterests: 'Clinical trials',
        status: 'active',
      });

      const req = {
        user: { sub: 'supabase-user-1' },
      } as Parameters<MeController['getMe']>[0];
      const input = {
        displayName: 'Dr Real User',
        jobTitle: 'Research Fellow',
        institution: 'Research University',
        department: 'Medical Sciences',
      };

      const result = await controller.updateMe(req, input);

      expect(usersService.updateProfile).toHaveBeenCalledWith(
        'user-uuid-1',
        input,
      );
      expect(result.profileComplete).toBe(true);
      expect(result.missingProfileFields).toEqual([]);
    });
  });

  describe('deleteMe', () => {
    const now = Math.floor(Date.now() / 1000);

    it.each([
      { amr: undefined },
      { amr: { method: 'password', timestamp: now } },
      { amr: [null, { method: 'password', timestamp: String(now) }] },
      { amr: [{ method: 'password', timestamp: now + 600 }] },
      { amr: [{ method: 'recovery', timestamp: now }] },
      {
        amr: [
          { method: 'password', timestamp: now - 600 },
          { method: 'token_refresh', timestamp: now },
        ],
      },
    ])(
      'requires a recent password sign-in for deletion (case %#)',
      async ({ amr }) => {
        const req = {
          user: { sub: 'supabase-user-1', amr },
        } as Parameters<MeController['deleteMe']>[0];
        await expect(controller.deleteMe(req)).rejects.toThrow(
          ForbiddenException,
        );
        expect(accountDeletion.deleteAccount).not.toHaveBeenCalled();
      },
    );

    it('deletes the authenticated application and Supabase account', async () => {
      usersService.findByExternalAuthId.mockResolvedValue({
        id: 'user-uuid-1',
        email: 'real@example.com',
      });
      accountDeletion.deleteAccount.mockResolvedValue(undefined);
      const req = {
        user: {
          sub: 'supabase-user-1',
          amr: [{ method: 'password', timestamp: now - 1 }],
        },
      } as Parameters<MeController['deleteMe']>[0];

      await expect(controller.deleteMe(req)).resolves.toBeUndefined();

      expect(accountDeletion.deleteAccount).toHaveBeenCalledWith({
        id: 'user-uuid-1',
        externalAuthId: 'supabase-user-1',
      });
    });
  });
});
