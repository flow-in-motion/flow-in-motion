import { NotFoundException } from '@nestjs/common';
import { UsersService } from '../../users/users.service';
import { AnalyticsService } from '../services/analytics.service';
import { AnalyticsController } from './analytics.controller';

describe('AnalyticsController before trial approval', () => {
  it('rejects event collection and live summaries before looking up users or data', async () => {
    const users = { findByExternalAuthId: jest.fn() };
    const analytics = { recordEvent: jest.fn(), summary: jest.fn() };
    const controller = new AnalyticsController(
      analytics as unknown as AnalyticsService,
      users as unknown as UsersService,
    );
    const request = {
      user: { sub: 'synthetic-auth-id' },
    } as Parameters<AnalyticsController['recordEvent']>[1];

    await expect(
      controller.recordEvent('synthetic-workspace', request, {
        name: 'project_created',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      controller.summary('synthetic-workspace', {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(users.findByExternalAuthId).not.toHaveBeenCalled();
    expect(analytics.recordEvent).not.toHaveBeenCalled();
    expect(analytics.summary).not.toHaveBeenCalled();
  });
});
