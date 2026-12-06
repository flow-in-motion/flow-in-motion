import { drizzle } from 'drizzle-orm/pg-proxy';
import type { DrizzleService } from '../../../db/drizzle.service';
import type { TaskListOrderOptions } from '../dto/task-list-query.dto';
import { TasksRepository } from './tasks.repository';

const defaultOrder = '"tasks"."created_at" desc, "tasks"."id" desc';

async function listTasks(options?: TaskListOrderOptions) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle((query, params) => {
    queries.push({ sql: query.replace(/\s+/g, ' '), params });
    return Promise.resolve({ rows: [] });
  });
  const repository = new TasksRepository({ db } as unknown as DrizzleService);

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
  return { rows: queries[0]!, totals: queries[1]! };
}

function taskWhere(query: string) {
  const where = query.match(
    /where \("tasks"\."tenant_id" = .+?(?= order by |$)/,
  )?.[0];
  if (!where) throw new Error('Expected a task filter');
  return where.replace(/\$\d+/g, '$n');
}

describe('TasksRepository list ordering and due filters', () => {
  it('keeps the legacy order when sortBy is omitted, even with a direction', async () => {
    const { rows } = await listTasks({ sortDirection: 'asc' });
    expect(rows.sql).toContain(`order by ${defaultOrder} limit`);
    expect(rows.sql).not.toContain('sum(');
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
        const { rows } = await listTasks({ sortBy, sortDirection });
        const order = rows.sql.match(/ order by (.+?) limit /)?.[1];
        if (!order) throw new Error('Expected a task sort');
        expect(order).toContain(key);
        expect(order).toContain(` ${sortDirection} nulls last,`);
        expect(order.endsWith(defaultOrder)).toBe(true);
        if (sortBy === 'due') {
          expect(order).toContain(
            "when 'Critical' then 1 when 'High' then 2 when 'Medium' then 3 when 'Low' then 4 end asc nulls last, lower(\"tasks\".\"title\") asc,",
          );
        }
      }
    },
  );

  it('selects the same authorized label expression used to sort by link', async () => {
    const { rows } = await listTasks({ sortBy: 'linkedTo' });
    const label = rows.sql.match(
      /, (case when "tasks"\."module_id".*?end) from "tasks"/,
    )?.[1];
    expect(label).toContain(
      'coalesce(nullif(btrim("modules"."short_title"), \'\'), nullif(btrim("modules"."title"), \'\'), \'Untitled paper\')',
    );
    expect(label).toContain("'Unknown module'");
    expect(label).toContain(
      'coalesce("projects"."title", \'Unknown project\')',
    );
    expect(label).toContain("else 'General'");
    expect(rows.sql).toContain(`order by lower(${label}) asc nulls last`);
    expect(rows.sql).toContain(
      '"modules"."tenant_id" = "tasks"."tenant_id" and public.check_module_access(',
    );
    expect(rows.sql).toContain(
      '"projects"."tenant_id" = "tasks"."tenant_id" and ("projects"."user_id" =',
    );
    expect(rows.sql).toContain('or public.is_project_collaborator(');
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
