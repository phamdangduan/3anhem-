import { Transform } from 'class-transformer';
import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';

function emptyToNull({ value }: { value: unknown }): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

export class InitiatePaymentDto {
  @IsUUID()
  booking_id!: string;

  @IsString()
  @IsIn(['sepay', 'wallet'])
  payment_method!: 'sepay' | 'wallet';

  @IsOptional()
  @Transform(emptyToNull)
  @IsIn(['full_100', 'deposit_30'])
  payment_type?: 'full_100' | 'deposit_30' | null;
}

export class ConfirmCashPaymentDto {
  @IsOptional()
  @Transform(emptyToNull)
  @IsUUID()
  booking_id?: string | null;
}
