import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export const BLOCK_TYPES = [
  'maintenance',
  'staff_leave',
  'private_event',
  'fully_booked',
  'other',
] as const;

export type AvailabilityBlockType = (typeof BLOCK_TYPES)[number];
export type ServiceAvailabilityDocument = HydratedDocument<ServiceAvailability>;

@Schema({
  collection: 'service_availabilities',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class ServiceAvailability {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  service_id!: string;

  @Prop({ type: String, required: true })
  available_date!: string;

  @Prop({ type: Number, default: 0, required: true })
  total_slots!: number;

  @Prop({ type: Number, default: 0, required: true })
  booked_slots!: number;

  @Prop({ type: Number, default: null })
  price_override!: number | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_blocked!: boolean;

  @Prop({ type: String, default: null })
  block_reason!: string | null;

  @Prop({ type: String, default: null })
  block_type!: AvailabilityBlockType | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ServiceAvailabilitySchema = SchemaFactory.createForClass(ServiceAvailability);
ServiceAvailabilitySchema.index({ service_id: 1, available_date: 1 }, { unique: true });

export function serializeAvailability(doc: Partial<ServiceAvailability>): Record<string, any> {
  return {
    id: doc.id,
    service_id: doc.service_id,
    available_date: doc.available_date ? String(doc.available_date).slice(0, 10) : null,
    total_slots: Number(doc.total_slots ?? 0),
    booked_slots: Number(doc.booked_slots ?? 0),
    price_override:
      doc.price_override !== null && doc.price_override !== undefined
        ? Number(doc.price_override)
        : null,
    is_blocked: Boolean(doc.is_blocked),
    block_reason: doc.block_reason ?? null,
    block_type: doc.block_type ?? null,
  };
}
