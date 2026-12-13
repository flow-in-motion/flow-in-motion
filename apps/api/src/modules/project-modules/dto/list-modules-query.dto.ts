import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from 'class-validator';
import { ProjectScopedPaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import {
  CURRENTLY_WITH_TYPES,
  type CurrentlyWithType,
} from './create-module.dto';

export const MODULE_SORT_FIELDS = [
  'dateAdded',
  'alphabetical',
  'progress',
  'project',
  'status',
  'priority',
  'stage',
  'submittedTo',
  'logged',
  'due',
  'currentlyWith',
] as const;
export const SORT_DIRECTIONS = ['asc', 'desc'] as const;

export type ModuleSortField = (typeof MODULE_SORT_FIELDS)[number];
export type SortDirection = (typeof SORT_DIRECTIONS)[number];

function toStringArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined ? [] : [value];
}

export class ListModulesQueryDto extends ProjectScopedPaginationQueryDto {
  @ApiPropertyOptional({
    type: Boolean,
    description: 'Include journal targets and submission history in search',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    value === 'true' ? true : value === 'false' ? false : value,
  )
  @IsBoolean()
  searchJournals?: boolean;

  @ApiPropertyOptional({ enum: MODULE_SORT_FIELDS, default: 'dateAdded' })
  @IsOptional()
  @IsIn(MODULE_SORT_FIELDS)
  sortBy?: ModuleSortField;

  @ApiPropertyOptional({ enum: SORT_DIRECTIONS, default: 'desc' })
  @IsOptional()
  @IsIn(SORT_DIRECTIONS)
  sortDirection?: SortDirection;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  statuses?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  stages?: string[];

  @ApiPropertyOptional({ enum: CURRENTLY_WITH_TYPES, isArray: true })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  @IsArray()
  @IsIn(CURRENTLY_WITH_TYPES, { each: true })
  currentlyWithTypes?: CurrentlyWithType[];

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  @IsArray()
  @IsUUID('4', { each: true })
  currentlyWithUserIds?: string[];

  @ApiPropertyOptional({ type: [String], format: 'uuid' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => toStringArray(value))
  @IsArray()
  @IsUUID('4', { each: true })
  currentlyWithInvitationIds?: string[];
}
