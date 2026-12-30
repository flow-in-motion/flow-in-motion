import { drizzle } from 'drizzle-orm/pg-proxy';
import { DrizzleService } from '../../../db/drizzle.service';
import { CalendarEventsRepository } from './calendar-events.repository';

describe('CalendarEventsRepository', () => {
  it('scopes milestone dates without returning register documents or notes', async () => {
    const queries: { sql: string; params: unknown[] }[] = [];
    const db = drizzle((sql, params) => {
      queries.push({ sql, params });
      return Promise.resolve({ rows: [] });
    });
    const repository = new CalendarEventsRepository({
      db,
    } as unknown as DrizzleService);
    await repository.findMilestones('tenant', 'caller', {
      from: '2027-01-01',
      through: '2027-01-31',
    });
    expect(queries).toHaveLength(5);
    for (const query of queries) {
      expect(query.params).toContain('tenant');
      expect(query.params).toContain('caller');
      expect(query.params).toContain('2027-01-01');
      expect(query.params).toContain('2027-01-31');
      expect(query.sql).not.toMatch(/"notes"|"documents"|"abstract"|"email"/);
      if (/hdr_people|professional_records|academic_reviews/.test(query.sql)) {
        expect(query.sql).toContain('"owner_user_id" =');
      } else {
        expect(query.sql).toContain('"archived_at" is null');
        expect(query.sql).toContain('public.check_module_access');
        expect(query.sql).toContain('"paper_project"."tenant_id" =');
        if (query.sql.includes('conference_modules')) {
          expect(query.sql).toContain(
            'public.is_conference_module_collaborator',
          );
          expect(query.sql).toContain(
            'public.is_conference_project_collaborator',
          );
          expect(query.sql).toContain('public.is_project_collaborator');
        }
      }
    }
  });
});
