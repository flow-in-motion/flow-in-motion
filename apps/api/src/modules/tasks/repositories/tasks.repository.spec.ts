import { drizzle } from 'drizzle-orm/pg-proxy';
import type { DrizzleService } from '../../../db/drizzle.service';
import type { TaskListOrderOptions } from '../dto/task-list-query.dto';
import { TasksRepository } from './tasks.repository';

const defaultOrder = '"tasks"."created_at" desc, "tasks"."id" desc';

function captureQueries(result: unknown[][] = []) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle((query, params) => {
    // The caller's shared task IDs are looked up before the list itself.
    if (query.startsWith('select "task_id" from')) {
      return Promise.resolve({ rows: [['shared-1']] });
    }
    queries.push({ sql: query, params });
    return Promise.resolve({ rows: result });
  });
  const repository = new TasksRepository({ db } as unknown as DrizzleService);
  return { repository, queries };
}

async function listTasks(options?: TaskListOrderOptions) {
  const { repository, queries } = captureQueries();
  await repository.findVisibleByTenant(
    'tenant-1',
    'user-1',
    20,
    20,
    undefined,
    undefined,
    false,
    undefined,
    undefined,
    undefined,
    options,
  );
  expect(queries).toHaveLength(2);
  const [rows, totals] = queries.map((query) => ({
    ...query,
    sql: query.sql.replace(/\s+/g, ' '),
  }));
  return { rows: rows!, totals: totals!, queries };
}

function taskWhere(query: string) {
  const where = query.match(
    /where \("tasks"\."tenant_id" = .+?(?= order by |$)/,
  )?.[0];
  if (!where) throw new Error('Expected a task filter');
  return where.replace(/\$\d+/g, '$n');
}

describe('TasksRepository list ordering and due filters', () => {
  it('keeps the default order and unfiltered totals without sortBy', async () => {
    const { queries } = await listTasks();
    expect(queries).toMatchInlineSnapshot(`
     [
       {
         "params": [
           "tenant-1",
           "user-1",
           "tenant-1",
           "user-1",
           20,
           20,
         ],
         "sql": "select "id", "display_id", "tenant_id", "project_id", "module_id", "created_by", "title", "description", "status_id", "priority_id", "visibility_id", "working_with", "estimated_hours", "due_date", "created_at", "updated_at" from "tasks" where ("tasks"."tenant_id" = $1 and ("tasks"."created_by" = $2 or exists (select "id" from "task_members" where ("task_members"."tenant_id" = $3 and "task_members"."task_id" = "tasks"."id" and "task_members"."user_id" = $4))) and (("tasks"."project_id" is null and "tasks"."module_id" is null) or public.task_parents_active("tasks"."id"))) order by "tasks"."created_at" desc, "tasks"."id" desc limit $5 offset $6",
       },
       {
         "params": [
           "tenant-1",
           "user-1",
           "tenant-1",
           "user-1",
         ],
         "sql": "select count(*)::int, count(*) filter (where "tasks"."status_id" is null or "tasks"."status_id" not in (select "enum"."id" from "enum" where "enum"."category" = 'task_status' and "enum"."value" = 'Complete'))::int from "tasks" where ("tasks"."tenant_id" = $1 and ("tasks"."created_by" = $2 or exists (select "id" from "task_members" where ("task_members"."tenant_id" = $3 and "task_members"."task_id" = "tasks"."id" and "task_members"."user_id" = $4))) and (("tasks"."project_id" is null and "tasks"."module_id" is null) or public.task_parents_active("tasks"."id")))",
       },
     ]
    `);
    expect((await listTasks({ sortDirection: 'asc' })).queries).toEqual(
      queries,
    );
  });

  it.each([
    ['task', 'lower("tasks"."title")'],
    [
      'description',
      'case when btrim("tasks"."description") <> \'\' then lower("tasks"."description") end',
    ],
    ['linkedTo', 'lower(case'],
    [
      'status',
      "when 'To do' then 1 when 'Underway' then 2 when 'Waiting' then 3 when 'Complete' then 4 end",
    ],
    [
      'priority',
      "when 'Critical' then 1 when 'High' then 2 when 'Medium' then 3 when 'Low' then 4 end",
    ],
    ['due', '"tasks"."due_date"'],
    ['est', '"tasks"."estimated_hours"'],
    ['logged', 'coalesce((select sum("task_time_entries"."duration_seconds")'],
    ['created', '"tasks"."created_at"'],
  ] as const)(
    'sorts %s both ways and keeps stable ties',
    async (sortBy, key) => {
      for (const sortDirection of ['asc', 'desc'] as const) {
        const { rows, totals } = await listTasks({ sortBy, sortDirection });
        const order = rows.sql.match(/ order by (.+?) limit /)?.[1];
        if (!order) throw new Error('Expected a task sort');
        expect(order).toContain(key);
        expect(order).toContain(` ${sortDirection} nulls last,`);
        expect(order.endsWith(defaultOrder)).toBe(true);
        const beforeOrder = rows.sql.split(' order by ')[0];
        expect(beforeOrder).not.toContain('sum(');
        expect(beforeOrder).not.toContain("'Unknown module'");
        expect(totals.sql).not.toMatch(/left join|sum\(|'Unknown module'/);
        if (sortBy !== 'linkedTo') expect(rows.sql).not.toContain('left join');
        if (sortBy !== 'logged') expect(order).not.toContain('sum(');
        if (sortBy === 'due') {
          expect(order).toContain(
            "when 'Critical' then 1 when 'High' then 2 when 'Medium' then 3 when 'Low' then 4 end asc nulls last, lower(\"tasks\".\"title\") asc,",
          );
        }
      }
    },
  );

  it('uses the authorized label expression only when ordering by the linked item', async () => {
    const { rows } = await listTasks({ sortBy: 'linkedTo' });
    const label = rows.sql.match(
      /order by lower\((case when "tasks"\."module_id".*?end)\) asc/,
    )?.[1];
    expect(label).toContain(
      'coalesce(nullif(btrim("modules"."short_title"), \'\'), nullif(btrim("modules"."title"), \'\'), \'Untitled paper\')',
    );
    expect(label).toContain("'Unknown module'");
    expect(label).toContain(
      'coalesce("projects"."title", \'Unknown project\')',
    );
    expect(label).toContain("else 'General'");
    const paperJoin = rows.sql.match(
      /left join "modules" on (.+?) left join "projects"/,
    )?.[1];
    expect(paperJoin).toContain('"modules"."tenant_id" = "tasks"."tenant_id"');
    expect(paperJoin).toContain(
      '"module_collaborators"."module_id" = "modules"."id"',
    );
    expect(paperJoin).toContain('"module_collaborators"."user_id" =');
    expect(paperJoin).toContain(
      '"projects"."id" = "modules"."project_id" and "projects"."user_id" =',
    );
    expect(paperJoin).not.toContain('check_module_access');
    expect(paperJoin).toContain('"modules"."created_by"');
    expect(paperJoin).toContain('"modules"."project_id" is null');
    expect(paperJoin).not.toContain('project_collaborators');
  });

  it.each([
    ['7', 6],
    ['14', 13],
    ['30', 29],
  ] as const)(
    'includes today through day %i of the window in rows and totals',
    async (due, daysAfterToday) => {
      const today = '2026-12-07';
      const { rows, totals } = await listTasks({ due, today });
      expect(taskWhere(rows.sql)).toBe(taskWhere(totals.sql));
      expect(taskWhere(rows.sql)).toContain(
        '"tasks"."due_date" between $n::date and $n::date + $n::integer',
      );
      expect(rows.params.slice(-5, -2)).toEqual([today, today, daysAfterToday]);
      expect(totals.params.slice(-3)).toEqual([today, today, daysAfterToday]);
      expect(totals.sql).toContain('count(*) filter');
    },
  );

  it.each([
    [{ due: 'overdue', today: '2026-12-07' }, '"tasks"."due_date" < $n::date'],
    [{ due: 'none' }, '"tasks"."due_date" is null'],
  ] as const)(
    'uses the same due condition for rows and totals: %j',
    async (options, condition) => {
      const { rows, totals } = await listTasks(options);
      expect(taskWhere(rows.sql)).toBe(taskWhere(totals.sql));
      expect(taskWhere(rows.sql)).toContain(condition);
    },
  );
});

describe('TasksRepository shared rows from other workspaces', () => {
  const filter = (query: string) =>
    query.match(/ where (.+?)(?= order by |$)/)![1]!.replace(/\$\d+/g, '$n');

  it('leaves the SQL unchanged without the flag', async () => {
    expect((await listTasks({ includeShared: false })).queries).toEqual(
      (await listTasks()).queries,
    );
  });

  it('adds only explicit memberships elsewhere, to rows and totals', async () => {
    const own = await listTasks();
    const shared = await listTasks({ includeShared: true });
    for (const key of ['rows', 'totals'] as const) {
      expect(filter(shared[key].sql)).toBe(
        filter(own[key].sql)
          .replace(
            '"tasks"."tenant_id" = $n and',
            '("tasks"."tenant_id" = $n or ("tasks"."id" in ($n) and "tasks"."created_by" <> $n)) and',
          )
          .replace(
            '"task_members"."tenant_id" = $n',
            '"task_members"."tenant_id" = "tasks"."tenant_id"',
          ),
      );
      expect(shared[key].params.slice(0, 5)).toEqual([
        'tenant-1',
        'shared-1',
        'user-1',
        'user-1',
        'user-1',
      ]);
    }
  });

  it('sorts rows from other workspaces by the shared label', async () => {
    const { rows } = await listTasks({
      includeShared: true,
      sortBy: 'linkedTo',
    });
    expect(rows.sql).toMatch(
      /order by lower\(case when "tasks"\."tenant_id" <> \$\d+ then 'Shared with you' else case /,
    );
  });
});

describe('TasksRepository linked labels after paging', () => {
  it('batches distinct paper and project IDs with the same access rules as the lists', async () => {
    const { repository, queries } = captureQueries([
      ['paper-1', 'paper', 'Long title', 'Short title'],
      ['paper-2', 'paper', '', null],
      ['general-project', 'project', 'General', null],
    ]);
    const labels = await repository.findLinkedLabels('tenant-1', 'member-1', [
      { moduleId: 'paper-1', projectId: 'paper-parent' },
      { moduleId: 'paper-1', projectId: 'paper-parent' },
      { moduleId: 'paper-2', projectId: null },
      { moduleId: null, projectId: 'general-project' },
      { moduleId: null, projectId: null },
    ]);

    expect(queries).toHaveLength(1);
    const { sql, params } = queries[0]!;
    const [paperQuery, projectQuery] = sql.split(' union all ');
    expect(params).toEqual([
      'paper-1',
      'paper-2',
      'tenant-1',
      'member-1',
      'member-1',
      'member-1',
      'paper-parent',
      'general-project',
      'tenant-1',
    ]);
    expect(paperQuery).toContain('"modules"."archived_at" is null');
    expect(paperQuery).toContain('public.paper_parent_active("modules"."id")');
    expect(paperQuery).toContain(
      '"module_collaborators"."module_id" = "modules"."id"',
    );
    expect(paperQuery).toContain(
      '"projects"."id" = "modules"."project_id" and "projects"."user_id" =',
    );
    // The stub returns a General row the database row rules allow a non-owner to see.
    expect(projectQuery).toContain(
      'where ("projects"."id" in ($7, $8) and "projects"."tenant_id" = $9 and "projects"."archived_at" is null)',
    );
    expect(projectQuery).not.toContain('user_id');
    expect(labels.papers.get('paper-1')).toEqual({
      label: 'Short title',
      title: 'Long title',
    });
    expect(labels.papers.get('paper-2')?.label).toBe('Untitled paper');
    expect(labels.projects.get('general-project')).toBe('General');
  });

  it('skips lookups when the page has no linked items', async () => {
    const { repository, queries } = captureQueries();
    await expect(
      repository.findLinkedLabels('tenant-1', 'member-1', [
        { moduleId: null, projectId: null },
      ]),
    ).resolves.toEqual({ papers: new Map(), projects: new Map() });
    expect(queries).toHaveLength(0);
  });
});
