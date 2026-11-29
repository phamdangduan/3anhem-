import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { PROVIDER_STATUSES, ProviderStatus } from '../schemas/provider-profile.schema';

function nullableTrimmed({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class SetupProviderProfileDto {
  @IsString()
  @IsNotEmpty({ message: 'Tên doanh nghiệp không được để trống.' })
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  business_name!: string;

  @IsString()
  @IsNotEmpty({ message: 'Loại hình kinh doanh không được để trống.' })
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  business_type!: string;

  @IsString()
  @IsNotEmpty({ message: 'Số điện thoại không được để trống.' })
  @MaxLength(20)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  phone!: string;

  @IsString()
  @IsNotEmpty({ message: 'Địa chỉ không được để trống.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  address!: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;
}

export class UpdateProviderSettingsDto {
  @IsString()
  @IsNotEmpty({ message: 'Tên doanh nghiệp không được để trống.' })
  @MaxLength(255)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  business_name!: string;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(100)
  business_type?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  address?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  @MaxLength(20)
  phone?: string | null;

  @IsOptional()
  @Transform(nullableTrimmed)
  @IsString()
  description?: string | null;
}

export class UpdateProviderStatusDto {
  @IsString()
  @IsNotEmpty()
  @IsIn([...PROVIDER_STATUSES], { message: 'Trạng thái nhà cung cấp không hợp lệ.' })
  status!: ProviderStatus;

  @ValidateIf((o: UpdateProviderStatusDto) => o.status === 'rejected')
  @IsString({ message: 'Lý do từ chối không được để trống.' })
  @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối.' })
  @Transform(nullableTrimmed)
  rejection_reason?: string | null;
}
