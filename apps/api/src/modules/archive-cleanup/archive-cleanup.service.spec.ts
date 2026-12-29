import { DrizzleService } from '../../db/drizzle.service';
import { ArchiveCleanupService } from './archive-cleanup.service';

describe('ArchiveCleanupService', () => {
  it('cleans archives without capturing usage snapshots before trial approval', async () => {
    const execute = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ id: 'project-1' }] })
      .mockResolvedValueOnce({ rows: [] });
    const service = new ArchiveCleanupService({
      db: { execute },
    } as unknown as DrizzleService);

    await expect(service.handleCleanup()).resolves.toEqual({
      deletedProjects: [{ id: 'project-1' }],
      deletedModules: [],
      capturedDailySnapshots: 0,
    });
    expect(execute).toHaveBeenCalledTimes(2);
  });
});
