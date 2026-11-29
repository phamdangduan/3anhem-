import { Transform } from 'class-transformer';
import {
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { SERVICE_STATUSES, SERVICE_TYPES, ServiceStatus, ServiceType } from '../schemas/service.schema';

function emptyToUndefined({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  return value;
}

function emptyToUndefinedInt({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToNullInt({ value }: { value: unknown }): number | null | unknown {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToUndefinedNumber({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function nullableTrimmed({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Search DTO aligning Gate A3(i) in MASTER_MIGRATION_PLAN_V3_3.md:
 * `location_id` uses `@IsInt()` instead of legacy broken `uuid`.
 */
export class ServiceSearchDto {
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(100)
  keyword?: string;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt({ message: 'location_id phải là số nguyên.' })
  @Min(1)
  location_id?: number;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt({ message: 'category_id phải là số nguyên.' })
  @Min(1)
  category_id?: number;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  price_min?: number;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  price_max?: number;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt()
  @Min(1)
  @Max(50)
  limit?: number;
}

export class ProviderCreateServiceDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsString()
  @IsIn([...SERVICE_TYPES])
  type!: ServiceType;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  category_id?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  location_id?: number | null;

  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  base_price!: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(20)
  price_unit?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(0)
  duration_days?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(0)
  duration_nights?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  max_guests?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  @Max(5)
  star_rating?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(10)
  checkin_time?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(10)
  checkout_time?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  total_bedrooms?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  total_bathrooms?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  vehicle_type?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  seats?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  transmission?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  fuel_type?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  inventory?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === undefined || value === null ? null : Number(value)))
  @IsNumber()
  latitude?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === undefined || value === null ? null : Number(value)))
  @IsNumber()
  longitude?: number | null;
}

export class ProviderUpdateServiceDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @IsIn([...SERVICE_TYPES])
  type?: ServiceType;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  category_id?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  location_id?: number | null;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  base_price?: number;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  address?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(20)
  price_unit?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(0)
  duration_days?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(0)
  duration_nights?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  max_guests?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  @Max(5)
  star_rating?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(10)
  checkin_time?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(10)
  checkout_time?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  total_bedrooms?: number | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  total_bathrooms?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  vehicle_type?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  seats?: number | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  transmission?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(50)
  fuel_type?: string | null;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt()
  @Min(1)
  inventory?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === undefined || value === null ? null : Number(value)))
  @IsNumber()
  latitude?: number | null;

  @IsOptional()
  @Transform(({ value }) => (value === '' || value === undefined || value === null ? null : Number(value)))
  @IsNumber()
  longitude?: number | null;
}

export class AdminCreateServiceDto extends ProviderCreateServiceDto {
  @IsUUID()
  provider_id!: string;

  @IsOptional()
  @IsIn([...SERVICE_STATUSES])
  status?: ServiceStatus;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  includes?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludes?: string[];
}

export class AdminUpdateServiceDto extends ProviderUpdateServiceDto {
  @IsOptional()
  @IsIn([...SERVICE_STATUSES])
  status?: ServiceStatus;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  rejection_reason?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  includes?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludes?: string[];
}

export class UpdateServiceStatusDto {
  @IsIn(['active', 'rejected'])
  status!: 'active' | 'rejected';

  @ValidateIf((o: UpdateServiceStatusDto) => o.status === 'rejected')
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối.' })
  @Transform(nullableTrimmed)
  rejection_reason?: string | null;
}

export class ModerateServiceDto {
  @IsIn(['approve', 'reject', 'manual'])
  decision!: 'approve' | 'reject' | 'manual';

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  reason?: string | null;
}

export class UpdateAmenitiesDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  amenities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  includes?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  excludes?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  @MaxLength(50, { each: true })
  tags?: string[];
}
