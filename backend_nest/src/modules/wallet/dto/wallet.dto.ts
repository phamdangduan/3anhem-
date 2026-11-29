import { Transform } from 'class-transformer';
import {
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

function emptyToNull({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class CreateWithdrawalRequestDto {
  @Transform(({ value }) => Number(value))
  @IsNumber()
  @Min(10000, { message: 'Số tiền rút tối thiểu là 10,000đ.' })
  amount!: number;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  bank_name!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  bank_account_number!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  bank_account_name!: string;
}

export class ApproveWithdrawalDto {
  @IsOptional()
  @Transform(emptyToNull)
  @IsString()
  admin_note?: string | null;
}

export class RejectWithdrawalDto {
  @IsString()
  @IsNotEmpty({ message: 'Vui lòng nhập lý do từ chối.' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  admin_note!: string;
}

export class AdminWithdrawalQueryDto {
  @IsOptional()
  @IsString()
  @IsIn(['all', 'pending', 'approved', 'rejected'])
  status?: 'all' | 'pending' | 'approved' | 'rejected';

  @IsOptional()
  @IsString()
  page?: string;
}
