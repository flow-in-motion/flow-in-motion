import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsOptional, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

export class ListConferencesDto extends PaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Local calendar date for the next-12-month dashboard window',
  })
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  dashboardDate?: string;
}
