import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type ReviewDocument = HydratedDocument<Review>;

@Schema({
  collection: 'reviews',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Review {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  // Nullable for public service feedbacks (POST /api/services/:id/feedbacks),
  // unique when present (non-null string) for booking reviews (POST /api/reviews).
  @Prop({ type: String, default: null })
  booking_id!: string | null;

  @Prop({ type: String, required: true })
  service_id!: string;

  @Prop({ type: String, required: true })
  user_id!: string;

  @Prop({ type: Number, required: true, min: 1, max: 5 })
  rating!: number;

  @Prop({ type: Number, default: null })
  rating_cleanliness!: number | null;

  @Prop({ type: Number, default: null })
  rating_service!: number | null;

  @Prop({ type: Number, default: null })
  rating_value!: number | null;

  @Prop({ type: String, default: null })
  content!: string | null;

  @Prop({ type: [String], default: [] })
  images!: string[];

  @Prop({ type: Boolean, default: false, required: true })
  is_verified!: boolean;

  @Prop({ type: String, default: null })
  provider_reply!: string | null;

  @Prop({ type: Date, default: null })
  provider_reply_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ReviewSchema = SchemaFactory.createForClass(Review);

ReviewSchema.index(
  { booking_id: 1 },
  { unique: true, partialFilterExpression: { booking_id: { $type: 'string' } } },
);
ReviewSchema.index({ service_id: 1, created_at: -1 });
ReviewSchema.index({ user_id: 1, created_at: -1 });
ReviewSchema.index({ rating: 1, provider_reply: 1, created_at: -1 });

export function serializeReview(
  review: Partial<Review> & {
    user?: Record<string, any> | null;
    service?: Record<string, any> | null;
    booking?: Record<string, any> | null;
  },
): Record<string, any> {
  const out: Record<string, any> = {
    id: review.id,
    booking_id: review.booking_id ?? null,
    service_id: review.service_id,
    user_id: review.user_id,
    rating: Number(review.rating ?? 0),
    rating_cleanliness:
      review.rating_cleanliness !== null && review.rating_cleanliness !== undefined
        ? Number(review.rating_cleanliness)
        : null,
    rating_service:
      review.rating_service !== null && review.rating_service !== undefined
        ? Number(review.rating_service)
        : null,
    rating_value:
      review.rating_value !== null && review.rating_value !== undefined
        ? Number(review.rating_value)
        : null,
    content: review.content ?? null,
    images: Array.isArray(review.images) ? review.images : [],
    is_verified: Boolean(review.is_verified),
    provider_reply: review.provider_reply ?? null,
    provider_reply_at: toIsoTimestamp(review.provider_reply_at),
    created_at: toIsoTimestamp(review.created_at),
    updated_at: toIsoTimestamp(review.updated_at),
  };

  if ('user' in review) {
    out.user = review.user ?? null;
  }
  if ('service' in review) {
    out.service = review.service ?? null;
  }
  if ('booking' in review) {
    out.booking = review.booking ?? null;
  }

  return out;
}
