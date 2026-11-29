import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type WalletDocument = HydratedDocument<Wallet>;

@Schema({
  collection: 'wallets',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Wallet {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  user_id!: string;

  @Prop({ type: Number, default: 0, required: true })
  balance!: number;

  @Prop({ type: Number, default: 0, required: true })
  escrow_balance!: number;

  @Prop({ type: Number, default: 0, required: true })
  locked_balance!: number;

  @Prop({ type: String, default: 'VND', required: true })
  currency!: string;

  created_at?: Date;
  updated_at?: Date;
}

export const WalletSchema = SchemaFactory.createForClass(Wallet);

export function serializeWallet(doc: Partial<Wallet>): Record<string, any> {
  return {
    id: doc.id,
    user_id: doc.user_id,
    balance: Number(doc.balance ?? 0),
    escrow_balance: Number(doc.escrow_balance ?? 0),
    locked_balance: Number(doc.locked_balance ?? 0),
    currency: doc.currency ?? 'VND',
    created_at: toIsoTimestamp(doc.created_at),
    updated_at: toIsoTimestamp(doc.updated_at),
  };
}
