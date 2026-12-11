import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListConferencesDto } from './list-conferences.dto';

const parse = (query: Record<string, unknown>) =>
  plainToInstance(ListConferencesDto, query);
const errors = (query: Record<string, unknown>) =>
  validateSync(parse(query), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((error) => error.property);

describe('ListConferencesDto', () => {
  it('accepts repeated options and normalizes a single selection', () => {
    const query = {
      sortBy: 'eventType',
      sortDirection: 'desc',
      today: '2026-12-11',
      eventTypes: ['Conference', 'PDW'],
      types: 'Full paper',
      intents: ['none', 'Presented'],
      deadlines: ['past', 'week', 'month', 'later'],
      pageSearch: 'Symposium',
      pageSize: 'all',
    };
    expect(errors(query)).toEqual([]);
    expect(parse(query)).toMatchObject({ ...query, types: ['Full paper'] });
  });

  it.each([
    ['sortDirection', 'asc'],
    ['today', '2026-12-11'],
    ['eventTypes', 'PDW'],
    ['types', 'Poster'],
    ['intents', 'none'],
    ['deadlines', 'week'],
    ['pageSearch', 'Symposium'],
  ])('requires sortBy with %s', (field, value) => {
    expect(errors({ [field]: value })).toContain('sortBy');
  });

  it.each([
    ['sortBy', 'startDate'],
    ['sortDirection', 'up'],
    ['today', '2026-02-29'],
    ['today', '2026-12-11T00:00:00Z'],
    ['eventTypes', 'conference'],
    ['eventTypes', Array<string>(8).fill('PDW')],
    ['types', 'Other'],
    ['types', 'Poster,Abstract'],
    ['intents', ['Considering', 'Not specified']],
    ['deadlines', ['today']],
    ['pageSearch', 'x'.repeat(201)],
  ])('validates %s', (field, value) => {
    expect(errors({ sortBy: 'conference', [field]: value })).toContain(field);
  });

  it('requires today only when deadlines are selected', () => {
    expect(errors({ sortBy: 'submissionDue', deadlines: 'week' })).toEqual([
      'today',
    ]);
    expect(errors({ sortBy: 'submissionDue' })).toEqual([]);
    expect(
      errors({ dashboardDate: '2026-12-11', search: 'test', pageSize: '50' }),
    ).toEqual([]);
  });
});
