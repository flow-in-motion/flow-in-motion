import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  CONFERENCE_EVENT_TYPES,
  CONFERENCE_INTENTS,
} from './create-conference.dto';

const SORT_FIELDS = [
  'conference',
  'eventType',
  'submissionDue',
  'conferenceDates',
  'type',
  'intent',
  'linkedProjects',
] as const;
const SORT_DIRECTIONS = ['asc', 'desc'] as const;
const SUBMISSION_TYPES = [
  'Abstract',
  'Full paper',
  'Poster',
  'By invitation',
] as const;
const INTENTS = [...CONFERENCE_INTENTS, 'none'] as const;
const DEADLINES = ['past', 'week', 'month', 'later'] as const;

export type ConferenceListOptions = Required<
  Pick<ListConferencesDto, 'sortBy'>
> &
  Pick<
    ListConferencesDto,
    | 'sortDirection'
    | 'today'
    | 'eventTypes'
    | 'types'
    | 'intents'
    | 'deadlines'
    | 'pageSearch'
  >;

function RepeatedChoice(values: readonly string[]) {
  return applyDecorators(
    ApiPropertyOptional({ enum: [...values], isArray: true }),
    IsOptional(),
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? [value] : value,
    ),
    IsArray(),
    ArrayMaxSize(values.length),
    IsIn(values, { each: true }),
  );
}

export class ListConferencesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Local calendar date for the next-12-month dashboard window',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dashboardDate?: string;

  @ApiPropertyOptional({
    enum: SORT_FIELDS,
    description: 'Opts into server sorting and filtering',
  })
  @ValidateIf((query: ListConferencesDto, value: unknown) =>
    [
      value,
      query.sortDirection,
      query.today,
      query.eventTypes,
      query.types,
      query.intents,
      query.deadlines,
      query.pageSearch,
    ].some((option) => option !== undefined),
  )
  @IsIn(SORT_FIELDS)
  sortBy?: (typeof SORT_FIELDS)[number];

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  sortDirection?: (typeof SORT_DIRECTIONS)[number];

  @ApiPropertyOptional({
    description: 'Local date (YYYY-MM-DD), required with deadline filters',
  })
  @ValidateIf(
    (query: ListConferencesDto, value: unknown) =>
      value !== undefined || Boolean(query.deadlines?.length),
  )
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  today?: string;

  @RepeatedChoice(CONFERENCE_EVENT_TYPES)
  eventTypes?: (typeof CONFERENCE_EVENT_TYPES)[number][];

  @RepeatedChoice(SUBMISSION_TYPES)
  types?: (typeof SUBMISSION_TYPES)[number][];

  @RepeatedChoice(INTENTS)
  intents?: (typeof INTENTS)[number][];

  @RepeatedChoice(DEADLINES)
  deadlines?: (typeof DEADLINES)[number][];

  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Search event and visible linked titles',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  pageSearch?: string;
}
