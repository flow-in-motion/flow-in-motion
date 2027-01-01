import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  Matches,
  ValidateIf,
} from 'class-validator';
import type { CalendarRange } from '../../../common/dto/calendar-range-query.dto';
import { LinkedWorkPaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const TASK_SORT_FIELDS = [
  'task',
  'description',
  'linkedTo',
  'status',
  'priority',
  'due',
  'est',
  'logged',
  'created',
] as const;
const SORT_DIRECTIONS = ['asc', 'desc'] as const;
const DUE_FILTERS = ['overdue', '7', '14', '30', 'none'] as const;

export type TaskListOrderOptions = Pick<
  TaskListQueryDto,
  'sortBy' | 'sortDirection' | 'due' | 'today' | 'includeShared'
> & { calendar?: CalendarRange };

function parseSelections(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) =>
      typeof item === 'string'
        ? item
            .split(',')
            .map((part) => part.trim())
            .filter(Boolean)
        : [item],
    );
  }

  return value;
}

export class TaskListQueryDto extends LinkedWorkPaginationQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: 'To do,Underway,Waiting',
    description: 'Comma-separated task statuses. Omit to include all.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseSelections(value))
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(['To do', 'Underway', 'Waiting', 'Complete'], { each: true })
  statuses?: string[];

  @ApiPropertyOptional({
    type: String,
    example: 'High,Critical',
    description: 'Comma-separated priorities. Omit to include all.',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => parseSelections(value))
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(['Low', 'Medium', 'High', 'Critical'], { each: true })
  priorities?: string[];

  @ApiPropertyOptional({ enum: TASK_SORT_FIELDS })
  @IsOptional()
  @IsIn(TASK_SORT_FIELDS)
  sortBy?: (typeof TASK_SORT_FIELDS)[number];

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  sortDirection?: (typeof SORT_DIRECTIONS)[number];

  @ApiPropertyOptional({ enum: DUE_FILTERS })
  @IsOptional()
  @IsIn(DUE_FILTERS)
  due?: (typeof DUE_FILTERS)[number];

  @ApiPropertyOptional({
    description:
      'Local date (YYYY-MM-DD) for due filters or unfiltered deadline counts',
  })
  @ValidateIf(
    (query: TaskListQueryDto, value: unknown) =>
      value != null || (query.due != null && query.due !== 'none'),
  )
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  today?: string;
}
