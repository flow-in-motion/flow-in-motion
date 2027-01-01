import { drizzle } from 'drizzle-orm/pg-proxy';
import { DrizzleService } from '../../../db/drizzle.service';
import type {
  ModuleSortField,
  SortDirection,
} from '../dto/list-modules-query.dto';
import { ProjectModulesRepository } from './project-modules.repository';

function setup() {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle((sql, params) => {
    // The caller's shared paper IDs are looked up before the list itself.
    if (sql.startsWith('select "module_id" from "module_collaborators"')) {
      return Promise.resolve({ rows: [['shared-1']] });
    }
    queries.push({ sql, params });
    return Promise.resolve({ rows: [] });
  });

  return {
    queries,
    repository: new ProjectModulesRepository({
      db,
    } as unknown as DrizzleService),
  };
}

describe('ProjectModulesRepository submitted journals', () => {
  it('selects the latest submission for each requested paper in one query', async () => {
    const { queries, repository } = setup();
    const moduleIds = [
      '00000000-0000-4000-8000-000000000001',
      '00000000-0000-4000-8000-000000000002',
    ];

    await repository.findLatestSubmissionsForModules(moduleIds);

    expect(queries).toHaveLength(1);
    const query = queries[0];
    if (!query) throw new Error('Expected a submission query');

    expect(query.sql).toContain(
      'distinct on ("module_submissions"."module_id")',
    );
    expect(query.sql).toContain(
      '"modules"."tenant_id" = "module_submissions"."tenant_id"',
    );
    expect(query.sql).toContain(
      'order by "module_submissions"."module_id" asc, ' +
        '"module_submissions"."submitted_date" desc, ' +
        '"module_submissions"."created_at" desc, ' +
        '"module_submissions"."id" desc',
    );

    for (const id of moduleIds) {
      expect(query.params).toContain(id);
    }

    // Select the latest record regardless of status. The service then
    // decides whether it represents a current submission.
    expect(query.params).not.toContain('Submitted');
    expect(query.params).not.toContain('Under review');
    expect(query.params).not.toContain('Resubmitted');
    expect(query.params).not.toContain('Revision requested');
  });

  it('does not query submissions for an empty paper list', async () => {
    const { queries, repository } = setup();

    expect(await repository.findLatestSubmissionsForModules([])).toEqual([]);
    expect(queries).toHaveLength(0);
  });
});

describe('ProjectModulesRepository list order', () => {
  it.each([
    [undefined, undefined],
    ['alphabetical', 'asc'],
    ['progress', 'desc'],
  ] as const)(
    'keeps the main SQL and parameters for %s %s',
    async (field, direction) => {
      const { queries, repository } = setup();
      await repository.findVisibleActiveByTenant(
        'tenant-1',
        'user-1',
        0,
        20,
        undefined,
        undefined,
        field,
        direction,
      );
      expect(queries).toMatchSnapshot();
    },
  );

  it.each([
    ['project', '"projects"."title"'],
    ['status', "when 'Proposed' then 0 when 'Active' then 1"],
    ['priority', "when 'Critical' then 0 when 'High' then 1"],
    ['stage', 'select lower(nullif(btrim("enum"."value"), \'\'))'],
    ['submittedTo', '"module_submissions"."submitted_date" desc'],
    ['logged', 'coalesce((select sum("task_time_entries"."duration_seconds")'],
    ['due', '"modules"."due_date"'],
    [
      'currentlyWith',
      'coalesce("users"."display_name", "module_invitations"."name"',
    ],
  ] satisfies [ModuleSortField, string][])(
    'orders %s with blanks last and stable ties',
    async (field, expression) => {
      for (const direction of ['asc', 'desc'] satisfies SortDirection[]) {
        const { queries, repository } = setup();
        await repository.findVisibleActiveByTenant(
          'tenant-1',
          'user-1',
          0,
          20,
          undefined,
          undefined,
          field,
          direction,
        );
        expect(queries).toHaveLength(2);
        const sql = queries[0]!.sql;
        expect(sql.slice(sql.indexOf(' order by '))).toContain(expression);
        expect(sql).toContain(
          `${direction} nulls last, "modules"."created_at" desc, "modules"."id" desc limit`,
        );
        expect(queries[1]!.sql).not.toContain('nulls last');
      }
    },
  );
});

describe('ProjectModulesRepository Unassigned stage filter', () => {
  async function stageQuery(stages: string[], visibleStageValues: string[]) {
    const { queries, repository } = setup();
    await repository.findVisibleActiveByTenant(
      'tenant-1',
      'user-1',
      0,
      20,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      stages,
      undefined,
      undefined,
      undefined,
      visibleStageValues,
    );
    return queries;
  }

  it('matches papers with no stage or a stage the workspace no longer shows', async () => {
    const [list, count] = await stageQuery(['Unassigned'], ['Drafting']);
    for (const query of [list!, count!]) {
      expect(query.sql).toContain('"modules"."pipeline_stage_id" is null');
      expect(query.sql).toContain('not exists');
      expect(query.params).toContain('Drafting');
      expect(query.params).not.toContain('Unassigned');
    }
  });

  it('combines Unassigned with named stages', async () => {
    const [list] = await stageQuery(['Unassigned', 'Drafting'], ['Drafting']);
    expect(list!.sql).toContain('"modules"."pipeline_stage_id" is null');
    expect(list!.params.filter((param) => param === 'Drafting')).toHaveLength(
      2,
    );
  });

  it('treats every paper as Unassigned when every stage is hidden', async () => {
    const [list] = await stageQuery(['Unassigned'], []);
    expect(list!.sql).toContain('true');
    expect(list!.sql).not.toContain('not exists');
  });

  it('keeps the named-stage filter unchanged without Unassigned', async () => {
    const [list] = await stageQuery(['Drafting'], []);
    expect(list!.sql).not.toContain('"modules"."pipeline_stage_id" is null');
    expect(list!.sql).not.toContain('not exists');
  });
});

describe('Dashboard journal search and R&R totals', () => {
  it.each([false, true])(
    'scopes journal matching to the requested mode (%s)',
    async (searchJournals) => {
      const { queries, repository } = setup();
      await repository.findVisibleActiveByTenant(
        'tenant-1',
        'user-1',
        0,
        5,
        undefined,
        'Geriatric Nursing',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        [],
        searchJournals,
      );
      expect(queries).toHaveLength(2);
      for (const query of queries) {
        expect(query.sql.includes('"target_journal" ilike')).toBe(
          searchJournals,
        );
        expect(query.sql.includes('"backup_journal" ilike')).toBe(
          searchJournals,
        );
        expect(
          query.sql.includes('"module_submissions"."journal_name" ilike'),
        ).toBe(searchJournals);
        expect(query.sql).toContain('"modules"."archived_at" is null');
        expect(query.params).toContain('tenant-1');
        expect(query.params).toContain('user-1');
        if (searchJournals) {
          expect(query.sql).toContain(
            '"module_submissions"."tenant_id" = "modules"."tenant_id"',
          );
          expect(query.sql).toContain(
            '"module_submissions"."module_id" = "modules"."id"',
          );
        }
      }
      expect(queries[0]!.params.at(-1)).toBe(5);
      expect(queries[1]!.sql).not.toContain('offset');
    },
  );

  it('counts only the latest revision request using stable submission ordering, without another query', async () => {
    const { queries, repository } = setup();
    await repository.findVisibleActiveByTenant('tenant-1', 'user-1', 0, 20);
    expect(queries).toHaveLength(2);
    expect(queries[1]!.sql).toContain(
      `order by "module_submissions"."submitted_date" desc, "module_submissions"."created_at" desc, "module_submissions"."id" desc limit $2)) = 'Revision requested'`,
    );
    expect(queries[1]!.sql).toContain(
      '"module_submissions"."tenant_id" = "modules"."tenant_id"',
    );
  });
});

describe('ProjectModulesRepository shared papers', () => {
  async function listQueries(includeShared: boolean) {
    const { queries, repository } = setup();
    await repository.findVisibleActiveByTenant(
      'tenant-1',
      'user-1',
      0,
      20,
      undefined,
      'aged care',
      'project',
      'asc',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      false,
      includeShared,
    );
    return queries;
  }
  const explicitShare =
    '("modules"."tenant_id" = $2 or ("modules"."id" in ($3) and "modules"."created_by" is distinct from $4))';

  it('stays inside the workspace without the flag', async () => {
    const [data, totals] = await listQueries(false);

    for (const query of [data!, totals!]) {
      expect(query.sql).toContain('"modules"."tenant_id" = $');
      expect(query.sql).not.toContain('is distinct from');
      expect(query.sql).not.toContain('"project_collaborators"');
    }
  });

  it('adds only explicit collaborations, keeping access and archive checks', async () => {
    const { queries, repository } = setup();
    await repository.findVisibleActiveByTenant(
      'tenant-1',
      'user-1',
      0,
      20,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      [],
      false,
      true,
    );
    const [data, totals] = queries;

    for (const query of [data!, totals!]) {
      expect(query.sql.replace(/\$\d+/g, '$')).toContain(
        explicitShare.replace(/\$\d+/g, '$'),
      );
      expect(query.sql).toContain(
        '"modules"."archived_at" is null and public.paper_parent_active("modules"."id")',
      );
      expect(query.sql).toContain('"modules"."project_id" is null');
    }
  });

  it('rates each paper against the stages of its own workspace', async () => {
    const { queries, repository } = setup();
    await repository.findVisibleActiveByTenant(
      'tenant-1',
      'user-1',
      0,
      20,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      ['Unassigned'],
      undefined,
      undefined,
      undefined,
      [],
      false,
      true,
    );
    for (const query of queries) {
      expect(query.sql).toContain('stage.tenant_id = "modules"."tenant_id"');
      expect(query.sql).toContain('), 0)::int = 0');
    }
  });

  it('only sorts and searches by project titles the caller may see', async () => {
    const [data, totals] = await listQueries(true);

    // Sort and search in the data query, search in the totals query.
    expect(data!.sql.split('from "project_collaborators"')).toHaveLength(3);
    expect(totals!.sql.split('from "project_collaborators"')).toHaveLength(2);
  });

  it('only returns other-workspace titles for projects the caller can open', async () => {
    const { queries, repository } = setup();

    await repository.findActiveProjectTitles('tenant-1', ['p1'], 'user-1');

    expect(queries[0]!.sql).toContain(
      '("projects"."tenant_id" = $1 or "projects"."user_id" = $2 or exists (',
    );
    expect(queries[0]!.sql).toContain('"project_collaborators"."user_id" = $3');
  });
});
