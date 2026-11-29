import { Transform } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import { ROOM_TYPE_RANKS, ROOM_TYPE_STATUSES, RoomTypeRank, RoomTypeStatus } from '../schemas/hotel-room-type.schema';
import { AvailabilityBlockType, BLOCK_TYPES } from '../schemas/service-availability.schema';

function nullableTrimmed({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function emptyToNullInt({ value }: { value: unknown }): number | null | unknown {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function parseBoolOptional({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}

export class CreateScheduleDto {
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  day_number!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  title!: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsArray()
  activities?: any[];

  @IsOptional()
  @IsArray()
  meals?: any[];
}

export class UpdateScheduleDto {
  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  day_number?: number;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  title?: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsArray()
  activities?: any[];

  @IsOptional()
  @IsArray()
  meals?: any[];
}

export class CreateRoomTypeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsOptional()
  @IsString()
  @IsIn([...ROOM_TYPE_RANKS])
  rank?: RoomTypeRank;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;

  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(0)
  base_price!: number;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  inventory!: number;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  capacity_adults!: number;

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
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];
}

export class UpdateRoomTypeDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name?: string;

  @IsOptional()
  @IsString()
  @IsIn([...ROOM_TYPE_RANKS])
  rank?: RoomTypeRank;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsNumber()
  @Min(0)
  base_price?: number;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  inventory?: number;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === '' ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  capacity_adults?: number;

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
  @IsArray()
  @IsString({ each: true })
  amenities?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  images?: string[];

  @IsOptional()
  @IsString()
  @IsIn([...ROOM_TYPE_STATUSES])
  status?: RoomTypeStatus;
}

export class BatchAvailabilityDto {
  @IsArray()
  @ArrayMinSize(1)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true, message: 'Ngày phải có định dạng YYYY-MM-DD.' })
  dates!: string[];

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  total_slots!: number;

  @IsOptional()
  @Transform(({ value }) => (value === undefined || value === null || value === '' ? null : Number(value)))
  @IsNumber()
  @Min(0)
  price_override?: number | null;

  @IsOptional()
  @Transform(parseBoolOptional)
  @IsBoolean()
  is_blocked?: boolean;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(255)
  block_reason?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsIn([...BLOCK_TYPES])
  block_type?: AvailabilityBlockType | null;
}
