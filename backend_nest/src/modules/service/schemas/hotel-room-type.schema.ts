import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const ROOM_TYPE_RANKS = ['standard', 'deluxe', 'premium', 'vip', 'entire_property'] as const;
export type RoomTypeRank = (typeof ROOM_TYPE_RANKS)[number];

export const ROOM_TYPE_STATUSES = ['active', 'inactive'] as const;
export type RoomTypeStatus = (typeof ROOM_TYPE_STATUSES)[number];

export type HotelRoomTypeDocument = HydratedDocument<HotelRoomType>;

@Schema({
  collection: 'hotel_room_types',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class HotelRoomType {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  service_id!: string;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({
    type: String,
    enum: ['standard', 'deluxe', 'premium', 'vip', 'entire_property'],
    default: 'standard',
    required: true,
  })
  rank!: RoomTypeRank;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({ type: Number, required: true })
  base_price!: number;

  @Prop({ type: Number, default: 1, required: true })
  inventory!: number;

  @Prop({ type: Number, default: 1, required: true })
  total_bedrooms!: number;

  @Prop({ type: Number, default: 1, required: true })
  total_bathrooms!: number;

  @Prop({ type: Number, default: 2, required: true })
  capacity_adults!: number;

  @Prop({ type: [String], default: [] })
  amenities!: string[];

  @Prop({ type: [String], default: [] })
  images!: string[];

  @Prop({ type: String, enum: ['active', 'inactive'], default: 'active', required: true })
  status!: RoomTypeStatus;

  created_at?: Date;
  updated_at?: Date;
}

export const HotelRoomTypeSchema = SchemaFactory.createForClass(HotelRoomType);
HotelRoomTypeSchema.index({ service_id: 1, status: 1 });

export function serializeRoomType(rt: Partial<HotelRoomType>): Record<string, any> {
  return {
    id: rt.id,
    service_id: rt.service_id,
    name: rt.name,
    rank: rt.rank ?? 'standard',
    description: rt.description ?? null,
    base_price: Number(rt.base_price ?? 0),
    inventory: Number(rt.inventory ?? 1),
    total_bedrooms: Number(rt.total_bedrooms ?? 1),
    total_bathrooms: Number(rt.total_bathrooms ?? 1),
    capacity_adults: Number(rt.capacity_adults ?? 2),
    amenities: rt.amenities ?? [],
    images: rt.images ?? [],
    status: rt.status ?? 'active',
    created_at: toIsoTimestamp(rt.created_at),
    updated_at: toIsoTimestamp(rt.updated_at),
  };
}
