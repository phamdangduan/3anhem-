import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import { COUPON_TYPES, CouponType } from '../schemas/coupon.schema';

function emptyToNullNumber({ value }: { value: unknown }): number | null | unknown {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToNullDate({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return String(value).trim();
}

function parseBoolOptional({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}

export class ApplyCouponDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  code!: string;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(0)
  order_amount!: number;
}

export class CreateCouponDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  code!: string;

  @IsString()
  @IsIn([...COUPON_TYPES])
  type!: CouponType;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(0)
  discount_value!: number;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsNumber()
  @Min(0)
  min_order_amount?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsNumber()
  @Min(0)
  max_discount?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsInt()
  @Min(1)
  usage_limit?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsInt()
  @Min(1)
  per_user_limit?: number | null;

  @IsOptional()
  @Transform(emptyToNullDate)
  @IsDateString()
  valid_from?: string | null;

  @IsOptional()
  @Transform(emptyToNullDate)
  @IsDateString()
  valid_until?: string | null;

  @IsOptional()
  @Transform(parseBoolOptional)
  @IsBoolean()
  is_public?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  assigned_users?: string[];
}

export class UpdateCouponDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toUpperCase() : value))
  code?: string;

  @IsOptional()
  @IsString()
  @IsIn([...COUPON_TYPES])
  type?: CouponType;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsNumber()
  @Min(0)
  discount_value?: number;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsNumber()
  @Min(0)
  min_order_amount?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsNumber()
  @Min(0)
  max_discount?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsInt()
  @Min(1)
  usage_limit?: number | null;

  @IsOptional()
  @Transform(emptyToNullNumber)
  @IsInt()
  @Min(1)
  per_user_limit?: number | null;

  @IsOptional()
  @Transform(emptyToNullDate)
  @IsDateString()
  valid_from?: string | null;

  @IsOptional()
  @Transform(emptyToNullDate)
  @IsDateString()
  valid_until?: string | null;

  @IsOptional()
  @Transform(parseBoolOptional)
  @IsBoolean()
  is_public?: boolean;

  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  assigned_users?: string[];
}
