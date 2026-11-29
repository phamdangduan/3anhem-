import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { HOLIDAY_TYPES, HolidayType } from '../schemas/system-holiday.schema';

function parseOptionalBoolean({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1' || value === 1) return true;
  if (value === 'false' || value === '0' || value === 0) return false;
  return value;
}

export class CreateHolidayDto {
  @IsString()
  @IsNotEmpty({ message: 'Ngày lễ không được để trống.' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Định dạng ngày phải là YYYY-MM-DD.' })
  date!: string;

  @IsString()
  @IsNotEmpty({ message: 'Tên ngày lễ không được để trống.' })
  @MaxLength(255)
  name!: string;

  @IsString()
  @IsIn([...HOLIDAY_TYPES], { message: 'Loại ngày lễ không hợp lệ.' })
  type!: HolidayType;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  is_block_booking?: boolean;
}

export class UpdateHolidayDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Định dạng ngày phải là YYYY-MM-DD.' })
  date?: string;

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  name?: string;

  @IsOptional()
  @IsString()
  @IsIn([...HOLIDAY_TYPES])
  type?: HolidayType;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  is_block_booking?: boolean;
}
