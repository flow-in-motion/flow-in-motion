import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

const PROJECT_SORT_FIELDS = [
  'project',
  'role',
  'status',
  'papers',
  'notes',
  'scheduled',
  'due',
] as const;
const SORT_DIRECTIONS = ['asc', 'desc'] as const;

export type ProjectListOptions = Required<Pick<ListProjectsDto, 'sortBy'>> &
  Pick<
    ListProjectsDto,
    'sortDirection' | 'statuses' | 'roles' | 'includeShared'
  >;

const toArray = ({ value }: { value: unknown }): unknown =>
  typeof value === 'string' ? [value] : value;

export class ListProjectsDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    enum: PROJECT_SORT_FIELDS,
    description:
      'Lists General with the other projects, adds paper and note counts, and applies the options below',
  })
  @IsOptional()
  @IsIn(PROJECT_SORT_FIELDS)
  sortBy?: (typeof PROJECT_SORT_FIELDS)[number];

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS, default: 'asc' })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  sortDirection?: (typeof SORT_DIRECTIONS)[number];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  statuses?: string[];

  @ApiPropertyOptional({ type: [String], description: "The caller's role" })
  @IsOptional()
  @Transform(toArray)
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  roles?: string[];

  @ApiPropertyOptional({
    default: false,
    description:
      'Also list projects shared with the caller from other workspaces',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  includeShared?: boolean;
}
