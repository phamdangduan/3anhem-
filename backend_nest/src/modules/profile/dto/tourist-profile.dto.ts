import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { TouristGender } from '../schemas/tourist-profile.schema';

function nullableTrimmed({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDobInput({ value }: { value: unknown }): string | null | unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return trimmed;
}

export class UpdateTouristProfileDto {
  @IsString({ message: 'Họ tên không hợp lệ.' })
  @IsNotEmpty({ message: 'Họ tên không được để trống.' })
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  name!: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(20)
  phone_number?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsIn(['male', 'female', 'other'], { message: 'Giới tính không hợp lệ.' })
  gender?: TouristGender | null;

  @IsOptional()
  @Transform(normalizeDobInput)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày sinh phải theo định dạng YYYY-MM-DD.' })
  date_of_birth?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(100)
  nationality?: string | null;
}
