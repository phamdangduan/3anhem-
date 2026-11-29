import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const WITHDRAWAL_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export type WithdrawalRequestDocument = HydratedDocument<WithdrawalRequest>;

@Schema({
  collection: 'withdrawal_requests',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class WithdrawalRequest {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: Number, required: true })
  amount!: number;

  @Prop({ type: String, required: true })
  bank_name!: string;

  @Prop({ type: String, required: true })
  bank_account_number!: string;

  @Prop({ type: String, required: true })
  bank_account_name!: string;

  @Prop({ type: String, enum: [...WITHDRAWAL_STATUSES], default: 'pending', required: true })
  status!: WithdrawalStatus;

  @Prop({ type: String, default: null })
  admin_note!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const WithdrawalRequestSchema = SchemaFactory.createForClass(WithdrawalRequest);
WithdrawalRequestSchema.index({ user_id: 1, status: 1, created_at: -1 });
WithdrawalRequestSchema.index({ status: 1, created_at: -1 });

export function serializeWithdrawalRequestBase(
  doc: Partial<WithdrawalRequest>,
): Record<string, any> {
  return {
    id: doc.id,
    user_id: doc.user_id,
    amount: Number(doc.amount ?? 0),
    bank_name: doc.bank_name,
    bank_account_number: doc.bank_account_number,
    bank_account_name: doc.bank_account_name,
    status: doc.status ?? 'pending',
    admin_note: doc.admin_note ?? null,
    created_at: toIsoTimestamp(doc.created_at),
    updated_at: toIsoTimestamp(doc.updated_at),
  };
}
