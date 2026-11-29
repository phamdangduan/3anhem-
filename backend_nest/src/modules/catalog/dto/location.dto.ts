import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

function emptyToNullInt({ value }: { value: unknown }): number | null | unknown {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToNullString({ value }: { value: unknown }): string | null | unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function emptyToUndefinedString({ value }: { value: unknown }): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseBoolOptional({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}

export class LocationDto {
  @IsString({ message: 'Tên địa điểm không hợp lệ.' })
  @IsNotEmpty({ message: 'Tên địa điểm không được để trống.' })
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsOptional()
  @Transform(emptyToUndefinedString)
  @IsString()
  @MaxLength(255)
  slug?: string;

  @IsOptional()
  @Transform(emptyToNullInt)
  @IsInt({ message: 'parent_id phải là số nguyên.' })
  @Min(1)
  parent_id?: number | null;

  @IsOptional()
  @Transform(emptyToNullString)
  @IsString()
  @MaxLength(2048)
  image_url?: string | null;

  @IsOptional()
  @Transform(parseBoolOptional)
  @IsBoolean()
  is_popular?: boolean;

  @IsOptional()
  @Transform(({ value }) => (value === null || value === undefined ? '' : String(value)))
  @IsString()
  description?: string;

  @IsOptional()
  @Transform(emptyToUndefinedString)
  @IsString()
  @MaxLength(5)
  country_code?: string;
}
