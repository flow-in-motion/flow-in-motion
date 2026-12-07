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
        expect(queries[1]!.sql).not.toContain('order by');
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
