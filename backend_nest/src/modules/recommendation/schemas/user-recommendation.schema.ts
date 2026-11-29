import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';

export type UserRecommendationDocument = HydratedDocument<UserRecommendation>;

@Schema({
  collection: 'user_recommendations',
  versionKey: false,
})
export class UserRecommendation {
  @Prop({ type: String, required: true, unique: true })
  user_id!: string;

  @Prop({ type: Number, default: null })
  location_id!: number | null;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  suggested_services!: Record<string, any>[];

  @Prop({ type: String, default: null })
  last_anchor_type!: string | null;

  @Prop({ type: Date, default: () => new Date(), required: true })
  updated_at!: Date;
}

export const UserRecommendationSchema = SchemaFactory.createForClass(UserRecommendation);
