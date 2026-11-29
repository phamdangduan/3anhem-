import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { PAYMENT_METHODS, PAYMENT_TYPES, PaymentMethod, PaymentType } from '../schemas/booking.schema';

function emptyToNull({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function emptyToZeroInt({ value }: { value: unknown }): number | unknown {
  if (value === undefined || value === null || value === '') return 0;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

function emptyToUndefinedInt({ value }: { value: unknown }): unknown {
  if (value === undefined || value === null || value === '') return undefined;
  const num = Number(value);
  return Number.isNaN(num) ? value : num;
}

export class CreateBookingDto {
  @IsUUID()
  service_id!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày nhận dịch vụ phải có định dạng YYYY-MM-DD.' })
  check_in_date!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Ngày trả dịch vụ phải có định dạng YYYY-MM-DD.' })
  check_out_date?: string | null;

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(50)
  num_adults!: number;

  @IsOptional()
  @Transform(emptyToZeroInt)
  @IsInt()
  @Min(0)
  @Max(20)
  num_children?: number;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt()
  @Min(1)
  @Max(20)
  quantity?: number;

  @IsOptional()
  @Transform(emptyToUndefinedInt)
  @IsInt()
  @Min(1)
  @Max(20)
  num_rooms?: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  contact_name!: string;

  @IsEmail()
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  contact_email!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  contact_phone!: string;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(1000)
  special_requests?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(50)
  coupon_code?: string | null;

  @IsString()
  @IsIn([...PAYMENT_METHODS])
  payment_method!: PaymentMethod;

  @IsOptional()
  @Transform(emptyToNull)
  @IsIn([...PAYMENT_TYPES])
  payment_type?: PaymentType | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  room_type_id?: string | null;

  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  affiliate_post_id?: string | null;
}

export class CancelBookingDto {
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(500)
  cancel_reason?: string | null;
}

export class ProviderUpdateBookingStatusDto {
  @IsString()
  @IsIn(['confirmed', 'ongoing', 'completed', 'cancelled'])
  status!: 'confirmed' | 'ongoing' | 'completed' | 'cancelled';

  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  @MaxLength(500)
  cancel_reason?: string | null;
}

export class AdminUpdateBookingStatusDto {
  @IsString()
  @IsIn(['cancelled'])
  status!: 'cancelled';

  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập lý do hủy đơn.' })
  @MinLength(10, { message: 'Lý do hủy đơn phải có ít nhất 10 ký tự.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  cancel_reason!: string;
}
