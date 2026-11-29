import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

function emptyToNull({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class UpsertUpsellDto {
  // React UpsellManager.jsx sends `service_id` alongside `trigger_service_id` & `target_service_id`.
  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  service_id?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  trigger_service_id?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  trigger_room_type_id?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? 1 : Number(value)))
  @IsInt()
  @Min(1)
  @Max(50)
  trigger_quantity?: number;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  target_service_id?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  target_room_type_id?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? 0 : Number(value)))
  @IsNumber()
  @Min(0)
  upsell_price_adjustment?: number;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  perk_service_id?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? 0 : Number(value)))
  @IsInt()
  @Min(0)
  @Max(100)
  perk_discount_percent?: number;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined) return undefined;
    if (typeof value === 'boolean') return value;
    if (value === 'true' || value === '1' || value === 1) return true;
    if (value === 'false' || value === '0' || value === 0) return false;
    return value;
  })
  @IsBoolean()
  is_active?: boolean;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(1000)
  description?: string | null;
}

export class CheckUpsellItemDto {
  @IsUUID()
  service_id!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  room_type_id?: string | null;
}

export class CheckAvailableUpsellsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CheckUpsellItemDto)
  items!: CheckUpsellItemDto[];
}
