import { BadRequestException, Injectable } from '@nestjs/common';
import { ReportQueryDto } from './report.dto';
import { ReportRepository } from './report.repository';
@Injectable()
export class ReportService {
  constructor(private readonly repository: ReportRepository) {}
  async generate(tenant: string, user: string, query: ReportQueryDto) {
    if (query.to < query.from)
      throw new BadRequestException('End date cannot be before start date');
    const sections = [];
    // One bounded query per selected section on the existing request transaction.
    for (const id of query.sections)
      sections.push(
        await this.repository.section(tenant, user, id, query.from, query.to),
      );
    return {
      from: query.from,
      to: query.to,
      generatedAt: new Date().toISOString(),
      timeZone: 'Australia/Sydney',
      sections,
    };
  }
}
