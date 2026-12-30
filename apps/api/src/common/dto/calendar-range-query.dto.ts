import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, Matches } from 'class-validator';

const dateOnly = /^(?!0000)\d{4}-\d{2}-\d{2}$/;

export class CalendarRangeQueryDto {
  @ApiPropertyOptional({ format: 'date', description: 'First day, inclusive' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(dateOnly)
  calendarFrom?: string;

  @ApiPropertyOptional({ format: 'date', description: 'Last day, inclusive' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(dateOnly)
  calendarThrough?: string;
}

export type CalendarRange = { from: string; through: string };

export function calendarRange({
  calendarFrom: from,
  calendarThrough: through,
}: CalendarRangeQueryDto = {}): CalendarRange | undefined {
  if (from === undefined && through === undefined) return;
  if (!from || !through || from > through) {
    throw new BadRequestException(
      'Supply calendarFrom and calendarThrough together in chronological order.',
    );
  }
  return { from, through };
}
