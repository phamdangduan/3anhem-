import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Long } from 'mongodb';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type ServiceUpsellDocument = HydratedDocument<ServiceUpsell>;

@Schema({
  collection: 'service_upsells',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class ServiceUpsell {
  // Allocated via CounterService.nextBigIntId('service_upsells') and stored as BSON Int64 (Long)
  @Prop({ type: SchemaTypes.Mixed, required: true, unique: true })
  id!: Long;

  // References users.id (matches PG service_upsells.provider_id FK -> users.id & Laravel parity)
  @Prop({ type: String, required: true })
  provider_id!: string;

  @Prop({ type: String, required: true })
  trigger_service_id!: string;

  @Prop({ type: String, default: null })
  trigger_room_type_id!: string | null;

  @Prop({ type: Number, default: 1, required: true })
  trigger_quantity!: number;

  @Prop({ type: String, default: null })
  target_service_id!: string | null;

  @Prop({ type: String, default: null })
  target_room_type_id!: string | null;

  @Prop({ type: Number, default: 0, required: true })
  upsell_price_adjustment!: number;

  @Prop({ type: String, default: null })
  perk_service_id!: string | null;

  @Prop({ type: Number, default: 0, required: true })
  perk_discount_percent!: number;

  @Prop({ type: Boolean, default: true, required: true })
  is_active!: boolean;

  @Prop({ type: String, default: null })
  description!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ServiceUpsellSchema = SchemaFactory.createForClass(ServiceUpsell);
ServiceUpsellSchema.index({ provider_id: 1, created_at: -1 });
ServiceUpsellSchema.index({ trigger_service_id: 1, trigger_room_type_id: 1, is_active: 1 });

export function serializeServiceUpsellBase(
  doc: Record<string, any>,
  serializeBigIntId: (val: Long | bigint | number | string) => number | string,
): Record<string, any> {
  return {
    id: serializeBigIntId(doc.id),
    provider_id: doc.provider_id,
    trigger_service_id: doc.trigger_service_id,
    trigger_room_type_id: doc.trigger_room_type_id ?? null,
    trigger_quantity: Number(doc.trigger_quantity ?? 1),
    target_service_id: doc.target_service_id ?? null,
    target_room_type_id: doc.target_room_type_id ?? null,
    upsell_price_adjustment: Math.round(Number(doc.upsell_price_adjustment ?? 0)),
    perk_service_id: doc.perk_service_id ?? null,
    perk_discount_percent: Math.round(Number(doc.perk_discount_percent ?? 0)),
    is_active: Boolean(doc.is_active ?? true),
    description: doc.description ?? null,
    created_at: toIsoTimestamp(doc.created_at),
    updated_at: toIsoTimestamp(doc.updated_at),
  };
}
