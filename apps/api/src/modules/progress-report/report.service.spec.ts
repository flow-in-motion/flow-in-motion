import { BadRequestException } from '@nestjs/common';
import { ReportService } from './report.service';
import { ReportRepository } from './report.repository';
describe('On-demand progress reports', () => {
  const repository = { section: jest.fn() };
  const service = new ReportService(repository as unknown as ReportRepository);
  beforeEach(() => {
    jest.resetAllMocks();
    repository.section.mockImplementation(
      (_t: string, _u: string, id: string) => ({ id, rows: [] }),
    );
  });
  it('queries only selected sections using the authenticated caller and workspace', async () => {
    const result = await service.generate('workspace', 'caller', {
      from: '2026-01-01',
      to: '2026-12-04',
      sections: ['papers', 'service'],
    });
    expect(repository.section.mock.calls).toEqual([
      ['workspace', 'caller', 'papers', '2026-01-01', '2026-12-04'],
      ['workspace', 'caller', 'service', '2026-01-01', '2026-12-04'],
    ]);
    expect(result.sections).toEqual([
      { id: 'papers', rows: [] },
      { id: 'service', rows: [] },
    ]);
    expect(result.timeZone).toBe('Australia/Sydney');
  });
  it('rejects reversed date ranges before accessing any data', async () => {
    await expect(
      service.generate('workspace', 'caller', {
        from: '2026-12-04',
        to: '2026-01-01',
        sections: ['papers'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.section).not.toHaveBeenCalled();
  });
  it('fails the complete report instead of silently omitting a failing section', async () => {
    repository.section.mockRejectedValue(new Error('Query failed'));
    await expect(
      service.generate('workspace', 'caller', {
        from: '2026-01-01',
        to: '2026-12-04',
        sections: ['papers'],
      }),
    ).rejects.toThrow('Query failed');
  });
});
