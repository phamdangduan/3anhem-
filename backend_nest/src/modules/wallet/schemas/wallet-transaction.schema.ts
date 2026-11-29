import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const WALLET_TRANSACTION_TYPES = [
  'deposit',
  'booking_payment',
  'refund',
  'commission',
  'affiliate_reward',
  'withdrawal',
  'revenue_allocation',
  'platform_fee',
  'final_payment',
] as const;
export type WalletTransactionType = (typeof WALLET_TRANSACTION_TYPES)[number];

export type WalletTransactionDocument = HydratedDocument<WalletTransaction>;

@Schema({
  collection: 'wallet_transactions',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: false },
})
export class WalletTransaction {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  wallet_id!: string;

  @Prop({ type: String, default: null })
  booking_id!: string | null;

  @Prop({ type: String, enum: [...WALLET_TRANSACTION_TYPES], required: true })
  type!: WalletTransactionType;

  @Prop({ type: Number, required: true })
  amount!: number;

  @Prop({ type: Number, required: true })
  balance_before!: number;

  @Prop({ type: Number, required: true })
  balance_after!: number;

  @Prop({ type: String, default: null })
  note!: string | null;

  @Prop({ type: String, default: null })
  momo_trans_id!: string | null;

  @Prop({ type: Number, default: null })
  momo_result_code!: number | null;

  @Prop({ type: Date, default: () => new Date() })
  created_at!: Date;
}

export const WalletTransactionSchema = SchemaFactory.createForClass(WalletTransaction);
WalletTransactionSchema.index({ wallet_id: 1, created_at: -1 });
WalletTransactionSchema.index({ wallet_id: 1, type: 1, created_at: -1 });
WalletTransactionSchema.index({ booking_id: 1 });

export function serializeWalletTransactionBase(
  doc: Partial<WalletTransaction>,
): Record<string, any> {
  return {
    id: doc.id,
    wallet_id: doc.wallet_id,
    booking_id: doc.booking_id ?? null,
    type: doc.type,
    amount: Number(doc.amount ?? 0),
    balance_before: Number(doc.balance_before ?? 0),
    balance_after: Number(doc.balance_after ?? 0),
    note: doc.note ?? null,
    momo_trans_id: doc.momo_trans_id ?? null,
    momo_result_code: doc.momo_result_code ?? null,
    created_at: toIsoTimestamp(doc.created_at),
  };
}
