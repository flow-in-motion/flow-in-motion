import { drizzle } from 'drizzle-orm/pg-proxy';
import { getTableColumns } from 'drizzle-orm';
import { conferences } from '@research-tracker/migrations';
import { DrizzleService } from '../../../db/drizzle.service';
import { ConferencesRepository } from './conferences.repository';

describe('ConferencesRepository', () => {
  function setup() {
    const queries: { sql: string; params: unknown[] }[] = [];
    const db = drizzle((sql, params) => {
      queries.push({ sql, params });
      return Promise.resolve({ rows: [] });
    });
    return {
      queries,
      repository: new ConferencesRepository({
        db,
      } as unknown as DrizzleService),
    };
  }

  it.each([
    ['first page', 0, undefined, undefined],
    ['later page', 40, undefined, undefined],
    ['dashboard', 20, undefined, '2026-12-11'],
    ['global search with literal wildcards', 0, 'Symposium_100%', undefined],
    ['dashboard plus search', 20, 'Symposium_100%', '2026-12-11'],
  ] as const)(
    'keeps the b442613 SQL and parameters for %s',
    async (_case, offset, search, dashboardDate) => {
      const { queries, repository } = setup();
      await repository.findVisiblePageByUser(
        'tenant',
        'user',
        offset,
        20,
        search,
        dashboardDate,
      );
      expect(queries).toHaveLength(2);
    // Escape line breaks so the snapshot preserves the exact SQL whitespace.
    expect(queries.map((query) => JSON.stringify(query))).toMatchSnapshot();
    },
  );

  it('filters dashboard dates before pagination and preserves tenant/user visibility in rows and count', async () => {
    const { queries, repository } = setup();
    await repository.findVisiblePageByUser(
      'tenant',
      'user',
      0,
      20,
      undefined,
      '2026-11-30',
    );
    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.sql).toContain(
        'coalesce("conferences"."end_date", "conferences"."start_date") >=',
      );
      expect(query.sql).toContain("interval '1 year'");
      expect(query.sql).toContain('"conferences"."preparation_date"');
      expect(query.sql).toContain('"conferences"."tenant_id" =');
      expect(query.sql).toContain('"conferences"."owner_user_id" =');
      expect(query.params).toContain('tenant');
      expect(query.params).toContain('user');
      expect(query.params).toContain('2026-11-30');
    }
  });
  it('returns all calendar dates with the original visibility rules and no notes payload', async () => {
    const { queries, repository } = setup();
    await repository.findCalendarByUser('tenant', 'user');
    expect(queries).toHaveLength(1);
    const query = queries[0];
    if (!query) throw new Error('Missing calendar query');
    expect(query.sql).not.toContain(' limit ');
    expect(query.sql).not.toContain('"notes"');
    expect(query.sql).toContain('"conferences"."preparation_date"');
    expect(query.params).toContain('tenant');
    expect(query.params).toContain('user');
  });
  it('lists owned active link options without a text filter for an empty search', async () => {
    const { queries, repository } = setup();
    const tenantId = '00000000-0000-4000-8000-000000000001';
    const userId = '00000000-0000-4000-8000-000000000002';

    await repository.searchOwnedLinkOptions(tenantId, userId, '');

    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.sql).not.toContain('ilike');
      expect(query.sql).toContain('"archived_at" is null');
      expect(query.sql).toContain('order by');
      expect(query.params).toContain(tenantId);
      expect(query.params).toContain(userId);
      expect(query.params).toContain('Owner');
    }
  });
  it('searches papers before pagination and also matches their parent project', async () => {
    const { queries, repository } = setup();

    await repository.searchOwnedLinkOptions(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      'Genome',
    );

    expect(queries).toHaveLength(2);
    const paperQuery = queries.find((query) =>
      query.sql.includes('"modules"."short_title"'),
    );
    expect(paperQuery).toBeDefined();
    expect(paperQuery!.sql).toContain('"projects"."title" ilike');
    expect(paperQuery!.sql).toContain('"projects"."display_id" ilike');
    expect(paperQuery!.sql).toContain('"modules"."archived_at" is null');
    expect(paperQuery!.sql).toContain('"projects"."archived_at" is null');
    expect(paperQuery!.sql).not.toContain(' limit ');
    expect(paperQuery!.params).toContain('%Genome%');
  });

  it('uses the same ownership rule for the link picker and the save check', async () => {
    const tenantId = '00000000-0000-4000-8000-000000000001';
    const userId = '00000000-0000-4000-8000-000000000002';
    const picker = setup();
    await picker.repository.searchOwnedLinkOptions(tenantId, userId, '');
    const projectCheck = setup();
    await projectCheck.repository.findLinkableProjectIds(
      tenantId,
      ['00000000-0000-4000-8000-000000000003'],
      userId,
    );
    const paperCheck = setup();
    await paperCheck.repository.findLinkableModuleIds(
      tenantId,
      ['00000000-0000-4000-8000-000000000004'],
      userId,
    );

    // The ownership part of each query, ignoring parameter numbers and the
    // picker's sort order.
    const ownershipRule = (sql: string) => {
      const sortStart = sql.indexOf(' order by ');
      return sql
        .slice(
          sql.indexOf('"projects"."user_id" ='),
          sortStart === -1 ? undefined : sortStart,
        )
        .replace(/\$\d+/g, '$');
    };
    const [pickerProjects, pickerPapers] = picker.queries.map((query) =>
      ownershipRule(query.sql),
    );

    // Created the project, or holds its Owner role.
    expect(pickerProjects).toContain('exists (select');
    expect(ownershipRule(projectCheck.queries[0]!.sql)).toBe(pickerProjects);
    // Owns the paper's project, or holds the paper's Owner role.
    expect(pickerPapers).toContain('"module_collaborators"');
    expect(ownershipRule(paperCheck.queries[0]!.sql)).toBe(pickerPapers);
  });

  it('only treats paper links as removable when the conference form is saved', async () => {
    const queries: string[] = [];
    // Answer the conference update with a row so the save carries on to the
    // paper links; every other statement returns nothing.
    const db = drizzle((sql) => {
      queries.push(sql);
      return Promise.resolve({
        rows: sql.startsWith('update "conferences"')
          ? [
              Object.keys(getTableColumns(conferences)).map(
                (key) =>
                  (
                    ({
                      id: 'conference-id',
                      tenantId: 'tenant-id',
                      ownerUserId: 'owner-id',
                      name: 'Conference',
                      eventType: 'Conference',
                      intents: [],
                      createdAt: '2026-01-01 00:00:00+00',
                      updatedAt: '2026-01-01 00:00:00+00',
                    }) as Record<string, unknown>
                  )[key] ?? null,
              ),
            ]
          : [],
      });
    });
    const repository = new ConferencesRepository({
      db,
    } as unknown as DrizzleService);

    await repository.update(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000005',
      { name: 'Conference' },
      undefined,
      [],
    );

    // The form only manages papers; project and typed submissions have no
    // paper and must never be picked up as "removed".
    const linkQuery = queries.find(
      (sql) =>
        sql.includes('from "conference_modules"') &&
        sql.includes(' for update'),
    );
    expect(linkQuery).toContain('"conference_modules"."module_id" is not null');
  });

  it('filters visible conferences by name, acronym, location and type when searching', async () => {
    const { queries, repository } = setup();

    await repository.findVisiblePageByUser(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      0,
      20,
      'robotics',
    );

    expect(queries).toHaveLength(2);
    for (const query of queries) {
      expect(query.sql).toContain('"conferences"."name" ilike');
      expect(query.sql).toContain('"conferences"."acronym" ilike');
      expect(query.sql).toContain('"conferences"."location" ilike');
      expect(query.params).toContain('%robotics%');
    }
  });

  it('loads submission states in one batch without losing inherited deadlines or archive checks', async () => {
    const { queries, repository } = setup();
    const tenantId = '00000000-0000-4000-8000-000000000001';
    const ids = [
      '00000000-0000-4000-8000-000000000005',
      '00000000-0000-4000-8000-000000000006',
    ];
    await repository.findSubmissionsForConferences(tenantId, ids);

    expect(queries).toHaveLength(1);
    const query = queries[0]!;
    expect(query.params).toEqual([tenantId, ...ids]);
    expect(query.sql).toContain('"conference_modules"."conference_id" in');
    expect(query.sql).toContain('"modules"."archived_at" is null');
    expect(query.sql).toContain('"paper_projects"."archived_at" is null');
    expect(query.sql).toContain('"submitted_projects"."archived_at" is null');
    expect(query.sql).not.toContain('"submission_due" is not null');
    expect(query.sql).not.toContain('"status" =');
    expect(query.sql).not.toContain(' limit ');
  });

  it('does not query submission states for an empty conference page', async () => {
    const { queries, repository } = setup();
    expect(
      await repository.findSubmissionsForConferences('tenant-1', []),
    ).toEqual([]);
    expect(queries).toHaveLength(0);
  });

  it('does not filter by text when there is no search term', async () => {
    const { queries, repository } = setup();

    await repository.findVisiblePageByUser(
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
      0,
      20,
    );

    for (const query of queries) {
      expect(query.sql).not.toContain('ilike');
    }
  });
});
