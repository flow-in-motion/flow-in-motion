import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RecordsService } from './records.service';
import { RecordsRepository } from './records.repository';
import { RecordKind } from './record.dto';
describe('Private Service and Ethics registers', () => {
  const repository = {
    page: jest.fn(),
    findOwned: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
    validProjects: jest.fn(),
    validPapers: jest.fn(),
    links: jest.fn(),
  };
  const service = new RecordsService(
    repository as unknown as RecordsRepository,
  );
  beforeEach(() => {
    jest.resetAllMocks();
    repository.create.mockResolvedValue({ id: 'record' });
    repository.findOwned.mockResolvedValue({
      id: 'record',
      startDate: '2026-12-01',
      endDate: null,
    });
    repository.update.mockResolvedValue({ id: 'record' });
    repository.validProjects.mockResolvedValue([]);
    repository.validPapers.mockResolvedValue([]);
    repository.links.mockResolvedValue({ projects: [], papers: [] });
  });
  it('creates a name-only service activity and adds no work links', async () => {
    await service.create('tenant', 'caller', RecordKind.Service, {
      name: ' Committee ',
    });
    expect(repository.create).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'service',
      { name: 'Committee' },
      [],
      [],
    );
  });
  it('creates a name-only ethics record without requiring an approval number or documents', async () => {
    await service.create('tenant', 'caller', RecordKind.Ethics, {
      name: 'Pending study',
    });
    expect(repository.create).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      { name: 'Pending study' },
      [],
      [],
    );
  });
  it('rejects unavailable projects/papers before writing the ethics record', async () => {
    await expect(
      service.create('tenant', 'caller', RecordKind.Ethics, {
        name: 'Study',
        paperIds: ['hidden'],
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(repository.create).not.toHaveBeenCalled();
  });
  it('keeps dates, amendment documents and validated links together', async () => {
    repository.validProjects.mockResolvedValue([{ id: 'project' }]);
    repository.validPapers.mockResolvedValue([{ id: 'paper' }]);
    const amendments = [
      {
        name: 'Recruitment',
        date: '2026-12-04',
        documents: [{ name: 'Amendment', url: 'https://example.org/a' }],
      },
    ];
    await service.create('tenant', 'caller', RecordKind.Ethics, {
      name: 'Study',
      approvalNumber: 'ABC',
      expiryDate: '2027-12-01',
      amendments,
      projectIds: ['project'],
      paperIds: ['paper'],
    });
    expect(repository.create).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      expect.objectContaining({ approvalNumber: 'ABC', amendments }),
      ['project'],
      ['paper'],
    );
  });
  it('normalises incomplete documents and saves and clears the optional ethics fields', async () => {
    await service.create('tenant', 'caller', RecordKind.Ethics, {
      name: 'Study',
      applicationDate: '2026-12-10',
      dataSharingStatus: 'Publicly available',
      documents: [
        {},
        { name: ' Pending document ' },
        { url: 'https://example.org/file' },
      ],
      amendments: [
        { name: 'Change', documents: [{}, { name: 'Pending attachment' }] },
      ],
    });
    expect(repository.create).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      expect.objectContaining({
        applicationDate: '2026-12-10',
        dataSharingStatus: 'Publicly available',
        documents: [
          { name: 'Pending document', url: '' },
          { name: '', url: 'https://example.org/file' },
        ],
        amendments: [
          {
            name: 'Change',
            documents: [{ name: 'Pending attachment', url: '' }],
          },
        ],
      }),
      [],
      [],
    );
    await service.update('tenant', 'caller', RecordKind.Ethics, 'record', {
      applicationDate: null,
      dataSharingStatus: null,
    });
    expect(repository.update).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      'record',
      { applicationDate: null, dataSharingStatus: null },
      undefined,
      undefined,
    );
  });
  it('a notes-only update preserves omitted fields and links', async () => {
    await service.update('tenant', 'caller', RecordKind.Ethics, 'record', {
      notes: ' Updated ',
    });
    expect(repository.update).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      'record',
      { notes: 'Updated' },
      undefined,
      undefined,
    );
  });
  it('clears explicitly removed links and optional fields', async () => {
    await service.update('tenant', 'caller', RecordKind.Ethics, 'record', {
      approvalNumber: null,
      documents: [],
      amendments: [],
      projectIds: [],
      paperIds: [],
    });
    expect(repository.update).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      'record',
      { approvalNumber: null, documents: [], amendments: [] },
      [],
      [],
    );
  });
  it('validates a changed end date against the retained start date', async () => {
    await expect(
      service.update('tenant', 'caller', RecordKind.Service, 'record', {
        endDate: '2026-11-01',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.update).not.toHaveBeenCalled();
  });
  it('does not disclose another owner record or its links', async () => {
    repository.findOwned.mockResolvedValue(undefined);
    await expect(
      service.detail('tenant', 'caller', RecordKind.Ethics, 'other'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(repository.links).not.toHaveBeenCalled();
  });
  it('fetches scoped link titles only after confirming ownership', async () => {
    repository.links.mockResolvedValue({
      projects: [{ recordId: 'record', id: 'p', title: 'Accessible project' }],
      papers: [],
    });
    expect(
      await service.detail('tenant', 'caller', RecordKind.Ethics, 'record'),
    ).toMatchObject({
      projects: [{ id: 'p', title: 'Accessible project' }],
      papers: [],
    });
    expect(repository.links).toHaveBeenCalledWith('tenant', 'caller', [
      'record',
    ]);
  });
  it('global search uses server pagination and refuses a truncated All result', async () => {
    repository.page.mockResolvedValue({ data: [], totalItems: 5010, page: 1 });
    await expect(
      service.list('tenant', 'caller', RecordKind.Service, {
        search: 'committee',
        pageSize: 'all',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(repository.page).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'service',
      'committee',
      1,
      5000,
    );
  });
  it('deletion is owner scoped and does not delete linked work', async () => {
    repository.remove.mockResolvedValue({ id: 'record' });
    await service.remove('tenant', 'caller', RecordKind.Ethics, 'record');
    expect(repository.remove).toHaveBeenCalledWith(
      'tenant',
      'caller',
      'ethics',
      'record',
    );
  });
});
