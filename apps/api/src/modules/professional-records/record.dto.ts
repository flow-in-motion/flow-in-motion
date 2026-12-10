import { PartialType } from '@nestjs/swagger';
import { Type, Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsDateString,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
export enum RecordKind {
  Service = 'service',
  Ethics = 'ethics',
}
export const SERVICE_CATEGORIES = [
  'University committee',
  'Panel',
  'Research centre directorship',
  'Citizenship role',
  'Journal editorial board',
  'Other',
] as const;
export const DATA_SHARING_STATUSES = [
  'Publicly available',
  'Under embargo',
  'Not to be shared',
  'Other',
] as const;
const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
class NamedRecordDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(300) name!: string;
  @IsOptional() @IsString() @MaxLength(20000) notes?: string | null;
}
export class ServiceFieldsDto extends NamedRecordDto {
  @IsOptional() @IsIn(SERVICE_CATEGORIES) category?:
    (typeof SERVICE_CATEGORIES)[number] | null;
  @IsOptional() @IsString() @MaxLength(300) organisation?: string | null;
  @IsOptional() @IsString() @MaxLength(300) role?: string | null;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string | null;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endDate?: string | null;
}
export class EthicsDocumentDto {
  @Transform(trim)
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsString()
  @MaxLength(300)
  name?: string;
  @Transform(trim)
  @ValidateIf((_o, value: unknown) => value !== undefined && value !== '')
  @IsUrl({ protocols: ['https', 'http'], require_protocol: true })
  @MaxLength(2000)
  url?: string;
}
export class EthicsAmendmentDto {
  @Transform(trim) @IsString() @IsNotEmpty() @MaxLength(300) name!: string;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date?: string | null;
  @IsOptional() @IsString() @MaxLength(20000) notes?: string | null;
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EthicsDocumentDto)
  documents!: EthicsDocumentDto[];
}
export class EthicsFieldsDto extends NamedRecordDto {
  @IsOptional() @IsString() @MaxLength(200) approvalNumber?: string | null;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  applicationDate?: string | null;
  @IsOptional() @IsIn(DATA_SHARING_STATUSES) dataSharingStatus?:
    (typeof DATA_SHARING_STATUSES)[number] | null;
  @IsOptional()
  @IsDateString({ strict: true })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiryDate?: string | null;
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => EthicsDocumentDto)
  documents?: EthicsDocumentDto[];
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => EthicsAmendmentDto)
  amendments?: EthicsAmendmentDto[];
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  projectIds?: string[];
  @ValidateIf((_o, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  paperIds?: string[];
}
export class CreateServiceDto extends ServiceFieldsDto {}
export class UpdateServiceDto extends PartialType(ServiceFieldsDto, {
  skipNullProperties: false,
}) {}
export class CreateEthicsDto extends EthicsFieldsDto {}
export class UpdateEthicsDto extends PartialType(EthicsFieldsDto, {
  skipNullProperties: false,
}) {}
export class ListRecordsDto extends PaginationQueryDto {}
