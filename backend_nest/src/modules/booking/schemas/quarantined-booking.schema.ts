import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type QuarantinedBookingDocument = HydratedDocument<QuarantinedBooking>;

/**
 * Strict Read-Only Schema for legacy anomalous bookings isolated during Phase 6 ETL
 * (MASTER_MIGRATION_PLAN_V3_3 Section E.4 & Section L.5).
 * Application code MUST NEVER insert, update, clear, or convert records in this collection at runtime.
 */
@Schema({
  collection: 'quarantined_bookings',
  versionKey: false,
})
export class QuarantinedBooking {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  booking_code!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  service_id!: string;

  @Prop({ type: String, required: true })
  provider_id!: string;

  @Prop({ type: String, default: null })
  payment_type!: string | null;

  @Prop({ type: String, default: 'pending' })
  payment_status!: string;

  @Prop({ type: String, default: 'pending' })
  status!: string;

  @Prop({ type: Number, required: true })
  total_amount!: number;

  @Prop({ type: Number, default: null })
  deposit_amount!: number | null;

  @Prop({ type: Number, default: null })
  remaining_amount!: number | null;

  @Prop({ type: String, required: true })
  anomaly_reason!: string;

  @Prop({ type: Date, required: true })
  quarantined_at!: Date;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  raw_record!: Record<string, any> | null;
}

export const QuarantinedBookingSchema = SchemaFactory.createForClass(QuarantinedBooking);
