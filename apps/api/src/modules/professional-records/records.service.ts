import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  assertAllFits,
  buildPaginationMeta,
  listPageSize,
} from '../../common/pagination';
import {
  CreateServiceDto,
  CreateEthicsDto,
  UpdateServiceDto,
  UpdateEthicsDto,
  RecordKind,
  ListRecordsDto,
} from './record.dto';
import { RecordsRepository, RecordValues } from './records.repository';
type Input =
  CreateServiceDto | CreateEthicsDto | UpdateServiceDto | UpdateEthicsDto;
@Injectable()
export class RecordsService {
  constructor(private readonly repository: RecordsRepository) {}
  async list(t: string, u: string, k: RecordKind, q: ListRecordsDto) {
    const size = listPageSize(q.pageSize ?? 20);
    const result = await this.repository.page(
      t,
      u,
      k,
      q.search,
      q.page ?? 1,
      size,
    );
    assertAllFits(q.pageSize ?? 20, result.totalItems);
    return {
      data: result.data,
      meta: buildPaginationMeta(result.page, size, result.totalItems),
    };
  }
  private async owned(t: string, u: string, k: RecordKind, id: string) {
    const row = await this.repository.findOwned(t, u, k, id);
    if (!row) throw new NotFoundException('Record not found');
    return row;
  }
  async detail(t: string, u: string, k: RecordKind, id: string) {
    const row = await this.owned(t, u, k, id);
    const links = await this.repository.links(t, u, [id]);
    return {
      ...row,
      projects: links.projects.map(({ recordId: _id, ...p }) => p),
      papers: links.papers.map(({ recordId: _id, ...p }) => p),
    };
  }
  private values(k: RecordKind, dto: Input): RecordValues {
    const source = dto as unknown as Record<string, unknown>;
    const fields = [
      'name',
      'notes',
      ...(k === RecordKind.Service
        ? ['category', 'organisation', 'role', 'startDate', 'endDate']
        : [
            'approvalNumber',
            'applicationDate',
            'dataSharingStatus',
            'expiryDate',
            'documents',
            'amendments',
          ]),
    ];
    const values = Object.fromEntries(
      fields
        .filter((f) => source[f] !== undefined)
        .map((f) => [
          f,
          typeof source[f] === 'string' ? source[f].trim() || null : source[f],
        ]),
    ) as RecordValues;
    const documents = (items: { name?: string; url?: string }[]) =>
      items
        .map((d) => ({ name: d.name?.trim() ?? '', url: d.url?.trim() ?? '' }))
        .filter((d) => d.name || d.url);
    if (k === RecordKind.Ethics) {
      const input = dto as CreateEthicsDto;
      if (input.documents !== undefined)
        values.documents = documents(input.documents);
      if (input.amendments !== undefined) {
        values.amendments = input.amendments.map((a) => ({
          ...a,
          documents: documents(a.documents),
        }));
      }
    }
    if ('name' in values && !values.name)
      throw new BadRequestException('Name is required');
    return values;
  }
  private dates(start?: string | null, end?: string | null) {
    if (start && end && end < start)
      throw new BadRequestException('End date cannot be before start date');
  }
  private async links(t: string, u: string, k: RecordKind, dto: Input) {
    if (k !== RecordKind.Ethics) return {};
    const input = dto as CreateEthicsDto;
    const projectIds =
      input.projectIds === undefined
        ? undefined
        : [...new Set(input.projectIds)];
    const paperIds =
      input.paperIds === undefined ? undefined : [...new Set(input.paperIds)];
    const [projects, papers] = await Promise.all([
      this.repository.validProjects(t, u, projectIds ?? []),
      this.repository.validPapers(t, u, paperIds ?? []),
    ]);
    if (
      projects.length !== (projectIds?.length ?? 0) ||
      papers.length !== (paperIds?.length ?? 0)
    )
      throw new ForbiddenException(
        'A selected project or paper is unavailable or inaccessible',
      );
    return { projectIds, paperIds };
  }
  async create(
    t: string,
    u: string,
    k: RecordKind,
    dto: CreateServiceDto | CreateEthicsDto,
  ) {
    const v = this.values(k, dto);
    if (!v.name) throw new BadRequestException('Name is required');
    this.dates(v.startDate, v.endDate);
    const links = await this.links(t, u, k, dto);
    return this.repository.create(
      t,
      u,
      k,
      v,
      links.projectIds ?? [],
      links.paperIds ?? [],
    );
  }
  async update(
    t: string,
    u: string,
    k: RecordKind,
    id: string,
    dto: UpdateServiceDto | UpdateEthicsDto,
  ) {
    const current = await this.owned(t, u, k, id);
    const v = this.values(k, dto);
    this.dates(
      v.startDate === undefined ? current.startDate : v.startDate,
      v.endDate === undefined ? current.endDate : v.endDate,
    );
    const links = await this.links(t, u, k, dto);
    const row = await this.repository.update(
      t,
      u,
      k,
      id,
      v,
      links.projectIds,
      links.paperIds,
    );
    if (!row) throw new NotFoundException('Record not found');
    return row;
  }
  async remove(t: string, u: string, k: RecordKind, id: string) {
    if (!(await this.repository.remove(t, u, k, id)))
      throw new NotFoundException('Record not found');
    return { message: 'Record deleted' };
  }
}
