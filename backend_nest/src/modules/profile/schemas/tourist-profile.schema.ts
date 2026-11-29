import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type TouristGender = 'male' | 'female' | 'other';
export type TouristProfileDocument = HydratedDocument<TouristProfile>;

@Schema({
  collection: 'tourist_profiles',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class TouristProfile {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true, unique: true })
  user_id!: string;

  @Prop({ type: String, default: null })
  name!: string | null;

  @Prop({ type: String, default: null })
  phone_number!: string | null;

  @Prop({ type: String, enum: ['male', 'female', 'other'], default: null })
  gender!: TouristGender | null;

  @Prop({ type: String, default: null })
  date_of_birth!: string | null;

  @Prop({ type: String, default: null })
  nationality!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const TouristProfileSchema = SchemaFactory.createForClass(TouristProfile);

export function serializeTouristProfile(profile: Partial<TouristProfile>): Record<string, any> {
  return {
    id: profile.id ?? null,
    user_id: profile.user_id ?? null,
    name: profile.name ?? null,
    phone_number: profile.phone_number ?? null,
    gender: profile.gender ?? null,
    date_of_birth: profile.date_of_birth ? String(profile.date_of_birth).slice(0, 10) : null,
    nationality: profile.nationality ?? null,
    created_at: toIsoTimestamp(profile.created_at),
    updated_at: toIsoTimestamp(profile.updated_at),
  };
}
