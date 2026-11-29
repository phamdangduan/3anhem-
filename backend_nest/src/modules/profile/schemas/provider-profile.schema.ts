import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const PROVIDER_STATUSES = ['pending', 'approved', 'rejected', 'suspended'] as const;
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];
export type ProviderProfileDocument = HydratedDocument<ProviderProfile>;

@Schema({
  collection: 'provider_profiles',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class ProviderProfile {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  user_id!: string;

  @Prop({ type: String, required: true })
  business_name!: string;

  @Prop({ type: String, default: null })
  business_type!: string | null;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop({ type: String, default: null })
  address!: string | null;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({
    type: String,
    enum: ['pending', 'approved', 'rejected', 'suspended'],
    default: 'pending',
    required: true,
  })
  status!: ProviderStatus;

  @Prop({ type: String, default: null })
  rejection_reason!: string | null;

  @Prop({ type: String, default: null })
  approved_by!: string | null;

  @Prop({ type: Date, default: null })
  approved_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ProviderProfileSchema = SchemaFactory.createForClass(ProviderProfile);
ProviderProfileSchema.index({ status: 1, created_at: -1 });

export function serializeProviderProfile(
  profile: Partial<ProviderProfile> & {
    user?: Record<string, any> | null;
    approver?: Record<string, any> | null;
    services?: Record<string, any>[];
  },
): Record<string, any> {
  const result: Record<string, any> = {
    id: profile.id,
    user_id: profile.user_id,
    business_name: profile.business_name,
    business_type: profile.business_type ?? null,
    phone: profile.phone ?? null,
    address: profile.address ?? null,
    description: profile.description ?? null,
    status: profile.status ?? 'pending',
    rejection_reason: profile.rejection_reason ?? null,
    approved_by: profile.approved_by ?? null,
    approved_at: toIsoTimestamp(profile.approved_at),
    created_at: toIsoTimestamp(profile.created_at),
    updated_at: toIsoTimestamp(profile.updated_at),
  };

  if (profile.user !== undefined) {
    result.user = profile.user;
  }
  if (profile.approver !== undefined) {
    result.approver = profile.approver;
  }
  if (profile.services !== undefined) {
    result.services = profile.services;
  }

  return result;
}
