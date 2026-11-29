import { Transform } from 'class-transformer';
import {
  IsArray,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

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
  if (value === null || value === '' || value === 'undefined') return null;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToUndefinedNumber({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

export class TrackBehaviorDto {
  @IsUUID()
  user_id!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  action_type!: string;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt()
  @Min(1)
  location_id?: number;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsString()
  @MaxLength(50)
  service_type?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  service_id?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsUUID()
  post_id?: string;

  @IsOptional()
  @IsString()
  comment_text?: string;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  dwell_time?: number;

  @IsOptional()
  @IsArray()
  tags?: any[];
}

export class InternalUpsertBehaviorDto {
  @IsOptional()
  @IsString()
  user_id?: string;

  @IsOptional()
  @IsString()
  action_type?: string;

  @IsOptional()
  @Transform(emptyToNullInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  location_id?: number | null;

  @IsOptional()
  @IsString()
  service_type?: string | null;

  @IsOptional()
  @IsString()
  service_id?: string | null;

  @IsOptional()
  @IsString()
  post_id?: string | null;

  @IsOptional()
  tag_id?: number | string | bigint | null;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  score?: number;

  @IsOptional()
  tags?: any;

  @IsOptional()
  metadata?: Record<string, any> | null;
}

export class InternalSaveRecommendationsDto {
  @IsString()
  @IsNotEmpty()
  user_id!: string;

  @IsOptional()
  @Transform(emptyToNullInt)
  @ValidateIf((_, v) => v !== null && v !== undefined)
  @IsInt()
  @Min(1)
  location_id?: number | null;

  @IsOptional()
  @IsArray()
  suggested_services?: Record<string, any>[];

  // Backward-compatibility alias for legacy BehaviorDatabaseController bug
  @IsOptional()
  @IsArray()
  recommendations?: Record<string, any>[];

  @IsOptional()
  @IsString()
  last_anchor_type?: string | null;
}
