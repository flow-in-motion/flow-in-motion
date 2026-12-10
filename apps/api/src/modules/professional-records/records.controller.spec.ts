import type { Server } from 'node:http';
import {
  ExecutionContext,
  INestApplication,
  ValidationPipe,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { TenantMemberGuard } from '../memberships/policies/tenant-member.guard';
import { UsersService } from '../users/users.service';
import { RecordsController } from './records.controller';
import { RecordsService } from './records.service';
import { ReportController } from '../progress-report/report.controller';
import { ReportService } from '../progress-report/report.service';
describe('Register and report HTTP boundaries', () => {
  let app: INestApplication<Server>;
  let authenticated = true;
  let member = true;
  const tenant = '33333333-3333-4333-8333-333333333333',
    id = '55555555-5555-4555-8555-555555555555';
  const records = {
    list: jest.fn(),
    detail: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    remove: jest.fn(),
  };
  const report = { generate: jest.fn() };
  const root = `/api/v1/tenant/${tenant}`;
  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [RecordsController, ReportController],
      providers: [
        { provide: RecordsService, useValue: records },
        { provide: ReportService, useValue: report },
        {
          provide: UsersService,
          useValue: {
            findByExternalAuthId: jest.fn().mockResolvedValue({ id: 'caller' }),
          },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate: (ctx: ExecutionContext) => {
          ctx.switchToHttp().getRequest<{ user?: { sub: string } }>().user = {
            sub: 'external',
          };
          return authenticated;
        },
      })
      .overrideGuard(TenantMemberGuard)
      .useValue({ canActivate: () => member })
      .compile();
    app = module.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
      }),
    );
    await app.init();
  });
  beforeEach(() => {
    authenticated = true;
    member = true;
    jest.clearAllMocks();
    records.create.mockResolvedValue({ id });
    records.update.mockResolvedValue({ id });
    report.generate.mockResolvedValue({ sections: [] });
  });
  afterAll(async () => app.close());
  it('requires authentication and active workspace membership for both features', async () => {
    for (const path of [
      '/professional-records/service',
      '/progress-report?from=2026-01-01&to=2026-12-04&sections=papers',
    ]) {
      authenticated = false;
      await request(app.getHttpServer())
        .get(root + path)
        .expect(403);
      authenticated = true;
      member = false;
      await request(app.getHttpServer())
        .get(root + path)
        .expect(403);
      member = true;
    }
    expect(records.list).not.toHaveBeenCalled();
    expect(report.generate).not.toHaveBeenCalled();
  });
  it('accepts the minimum service and ethics entry', async () => {
    for (const kind of ['service', 'ethics']) {
      await request(app.getHttpServer())
        .post(root + '/professional-records/' + kind)
        .send({ name: 'New record' })
        .expect(201);
      expect(records.create).toHaveBeenLastCalledWith(
        tenant,
        'caller',
        kind,
        expect.objectContaining({ name: 'New record' }),
      );
    }
  });
  it.each([
    { name: '' },
    { name: ' ' },
    { name: 'a'.repeat(301) },
    { name: 'Study', ownerUserId: id },
    { name: 'Study', paperIds: null },
    { name: 'Study', documents: null },
    {
      name: 'Study',
      amendments: [
        {
          name: 'Change',
          documents: [{ name: 'File', url: 'javascript:alert(1)' }],
        },
      ],
    },
    {
      name: 'Study',
      documents: [{ name: 'File', url: 'file:///private/file' }],
    },
    { name: 'Study', expiryDate: '2026-02-30' },
    { name: 'Study', applicationDate: '2026-02-30' },
    { name: 'Study', dataSharingStatus: 'Unrecognised' },
    { name: 'Study', documents: [{ name: 'a'.repeat(301) }] },
    { name: 'Study', documents: [{ url: null }] },
    { name: 'Study', paperIds: ['not-a-uuid'] },
  ])('rejects invalid or untrusted ethics input %#', async (body) => {
    await request(app.getHttpServer())
      .post(root + '/professional-records/ethics')
      .send(body)
      .expect(400);
    expect(records.create).not.toHaveBeenCalled();
  });
  it('rejects service fields on an ethics record and vice versa', async () => {
    await request(app.getHttpServer())
      .post(root + '/professional-records/ethics')
      .send({ name: 'Study', category: 'Panel' })
      .expect(400);
    await request(app.getHttpServer())
      .post(root + '/professional-records/service')
      .send({ name: 'Panel', approvalNumber: 'ABC' })
      .expect(400);
  });
  it('accepts optional document fields and the new ethics fields', async () => {
    for (const documents of [
      [],
      [{}],
      [{ name: 'Pending document' }],
      [{ url: 'https://example.org/file' }],
      [{ name: '', url: '' }],
    ]) {
      await request(app.getHttpServer())
        .post(root + '/professional-records/ethics')
        .send({
          name: 'Study',
          applicationDate: '2026-12-10',
          dataSharingStatus: 'Other',
          documents,
        })
        .expect(201);
    }
    await request(app.getHttpServer())
      .patch(root + `/professional-records/ethics/${id}`)
      .send({ applicationDate: null, dataSharingStatus: null })
      .expect(200);
    expect(records.update).toHaveBeenLastCalledWith(
      tenant,
      'caller',
      'ethics',
      id,
      expect.objectContaining({
        applicationDate: null,
        dataSharingStatus: null,
      }),
    );
    for (const field of [
      { applicationDate: '2026-12-10' },
      { dataSharingStatus: 'Other' },
    ]) {
      await request(app.getHttpServer())
        .post(root + '/professional-records/service')
        .send({ name: 'Panel', ...field })
        .expect(400);
    }
  });
  it('validates nested amendments and supports explicit field clearing', async () => {
    await request(app.getHttpServer())
      .patch(root + `/professional-records/ethics/${id}`)
      .send({
        approvalNumber: null,
        expiryDate: null,
        documents: [],
        amendments: [
          {
            name: 'Change',
            date: '2026-12-04',
            documents: [{ name: 'Approval', url: 'https://example.org/file' }],
          },
        ],
      })
      .expect(200);
    expect(records.update).toHaveBeenCalledWith(
      tenant,
      'caller',
      'ethics',
      id,
      expect.objectContaining({ approvalNumber: null, documents: [] }),
    );
  });
  it('rejects null or blank required names during editing', async () => {
    for (const name of [null, ' '])
      await request(app.getHttpServer())
        .patch(root + `/professional-records/service/${id}`)
        .send({ name })
        .expect(400);
    expect(records.update).not.toHaveBeenCalled();
  });
  it('does not accept caller/tenant overrides or unsafe section names in reports', async () => {
    for (const suffix of [
      '&userId=' + id,
      '&sections=analytics',
      '&sections=papers,papers',
      '&from=2026-02-30',
    ])
      await request(app.getHttpServer())
        .get(
          root +
            '/progress-report?from=2026-01-01&to=2026-12-04&sections=papers' +
            suffix,
        )
        .expect(400);
    expect(report.generate).not.toHaveBeenCalled();
  });
  it('passes only authenticated identity and validated dates/sections to reporting', async () => {
    await request(app.getHttpServer())
      .get(
        root +
          '/progress-report?from=2026-01-01&to=2026-12-04&sections=papers,service',
      )
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(report.generate).toHaveBeenCalledWith(
      tenant,
      'caller',
      expect.objectContaining({
        from: '2026-01-01',
        to: '2026-12-04',
        sections: ['papers', 'service'],
      }),
    );
  });
});
