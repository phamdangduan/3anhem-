import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type OutboxDispatchType = 'soketi' | 'email' | 'queue_job';
export type OutboxStatus = 'pending' | 'processing' | 'sent' | 'failed_dlq';
export type OutboxEventDocument = HydratedDocument<OutboxEvent>;

@Schema({
  collection: 'outbox_events',
  versionKey: false,
})
export class OutboxEvent {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  idempotency_key!: string;

  @Prop({ type: String, required: true })
  aggregate_type!: string;

  @Prop({ type: String, required: true })
  aggregate_id!: string;

  @Prop({ type: String, enum: ['soketi', 'email', 'queue_job'], required: true })
  dispatch_type!: OutboxDispatchType;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  channel!: string | string[] | null;

  @Prop({ type: String, default: null })
  event_name!: string | null;

  @Prop({ type: String, default: null })
  socket_id?: string | null;

  @Prop({ type: SchemaTypes.Mixed, required: true })
  payload!: Record<string, any>;

  @Prop({
    type: String,
    enum: ['pending', 'processing', 'sent', 'failed_dlq'],
    default: 'pending',
    required: true,
  })
  status!: OutboxStatus;

  @Prop({ type: Number, default: 0, required: true })
  attempts!: number;

  @Prop({ type: Number, default: 5, required: true })
  max_attempts!: number;

  @Prop({ type: Date, default: () => new Date(), required: true })
  next_retry_at!: Date;

  @Prop({ type: Date, default: null })
  locked_at!: Date | null;

  @Prop({ type: String, default: null })
  last_error!: string | null;

  @Prop({ type: Date, default: () => new Date(), required: true })
  created_at!: Date;

  @Prop({ type: Date, default: null })
  processed_at!: Date | null;
}

export const OutboxEventSchema = SchemaFactory.createForClass(OutboxEvent);

OutboxEventSchema.index({ status: 1, next_retry_at: 1 });
OutboxEventSchema.index({ locked_at: 1 });
OutboxEventSchema.index(
  { processed_at: 1 },
  {
    expireAfterSeconds: 14 * 24 * 60 * 60,
    partialFilterExpression: { status: 'sent' },
  },
);
