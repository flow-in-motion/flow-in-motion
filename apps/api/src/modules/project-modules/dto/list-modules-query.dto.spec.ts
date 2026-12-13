import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ListModulesQueryDto } from './list-modules-query.dto';

describe('ListModulesQueryDto journal search', () => {
  it.each([
    ['true', true],
    ['false', false],
    [true, true],
    [false, false],
    [undefined, undefined],
  ])('parses %s without treating false as true', (input, expected) => {
    const dto = plainToInstance(ListModulesQueryDto, { searchJournals: input });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.searchJournals).toBe(expected);
  });
  it.each(['yes', '1', '', ['true']])(
    'rejects invalid mode %s',
    (searchJournals) => {
      expect(
        validateSync(plainToInstance(ListModulesQueryDto, { searchJournals })),
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ property: 'searchJournals' }),
        ]),
      );
    },
  );
});
