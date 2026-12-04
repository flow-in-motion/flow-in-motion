import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  Matches,
} from 'class-validator';
export const REPORT_SECTIONS = [
  'projects',
  'papers',
  'tasks',
  'notes',
  'submissions',
  'conferences',
  'funding',
  'hdr',
  'reviews',
  'service',
  'ethics',
] as const;
export type ReportSectionId = (typeof REPORT_SECTIONS)[number];
export class ReportQueryDto {
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) from!: string;
  @IsDateString({ strict: true }) @Matches(/^\d{4}-\d{2}-\d{2}$/) to!: string;
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.split(',') : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(11)
  @ArrayUnique()
  @IsIn(REPORT_SECTIONS, { each: true })
  sections!: ReportSectionId[];
}
export interface ReportSection {
  id: ReportSectionId;
  title: string;
  description: string;
  columns: string[];
  rows: Record<string, string | null>[];
}
