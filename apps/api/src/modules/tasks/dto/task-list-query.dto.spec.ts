import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { TaskListQueryDto } from './task-list-query.dto';

describe('TaskListQueryDto', () => {
  it('accepts omitted filters', async () => {
    const dto = plainToInstance(TaskListQueryDto, {});

    expect(await validate(dto)).toEqual([]);
    expect(dto.statuses).toBeUndefined();
    expect(dto.priorities).toBeUndefined();
  });

  it('parses comma-separated selections and trims whitespace', async () => {
    const dto = plainToInstance(TaskListQueryDto, {
      statuses: 'To do, Underway, Waiting',
      priorities: 'High, Critical',
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.statuses).toEqual(['To do', 'Underway', 'Waiting']);
    expect(dto.priorities).toEqual(['High', 'Critical']);
  });

  it('accepts repeated query parameters', async () => {
    const dto = plainToInstance(TaskListQueryDto, {
      statuses: ['To do', 'Waiting'],
      priorities: ['High', 'Critical'],
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.statuses).toEqual(['To do', 'Waiting']);
    expect(dto.priorities).toEqual(['High', 'Critical']);
  });

  it('treats empty selections as no filtering', async () => {
    const dto = plainToInstance(TaskListQueryDto, {
      statuses: '',
      priorities: [],
    });

    expect(await validate(dto)).toEqual([]);
    expect(dto.statuses).toEqual([]);
    expect(dto.priorities).toEqual([]);
  });

  it.each([
    { statuses: 'Unknown status' },
    { priorities: 'Urgent' },
    { statuses: { value: 'Complete' } },
    { priorities: 5 },
    { statuses: 'To do,Underway,Waiting,Complete,To do' },
  ])('rejects invalid filters: %j', async (input) => {
    const dto = plainToInstance(TaskListQueryDto, input);

    expect((await validate(dto)).length).toBeGreaterThan(0);
  });

  it.each(['overdue', '7', '14', '30', 'none'])(
    'accepts the %s due filter with a local date',
    async (due) => {
      const dto = plainToInstance(TaskListQueryDto, {
        sortBy: 'linkedTo',
        sortDirection: 'desc',
        due,
        today: '2024-02-29',
      });
      expect(await validate(dto)).toEqual([]);
    },
  );

  it('accepts no-date filtering without a local date', async () => {
    expect(
      await validate(plainToInstance(TaskListQueryDto, { due: 'none' })),
    ).toEqual([]);
  });

  it.each(['overdue', '7', '14', '30'])(
    'requires today for the %s due filter',
    async (due) => {
      const dto = plainToInstance(TaskListQueryDto, { due });
      expect((await validate(dto)).map((error) => error.property)).toEqual([
        'today',
      ]);
    },
  );

  it.each([
    { sortBy: 'priorityId' },
    { sortDirection: 'up' },
    { due: '8' },
    { today: '2026-02-29' },
    { today: '2026-02-30' },
    { today: '2026-12-07T00:00:00Z' },
    { today: '2026-12-7' },
    { today: '2026-00-12' },
  ])('rejects invalid sort and date values: %j', async (input) => {
    const dto = plainToInstance(TaskListQueryDto, input);
    expect(await validate(dto)).not.toEqual([]);
  });
});
