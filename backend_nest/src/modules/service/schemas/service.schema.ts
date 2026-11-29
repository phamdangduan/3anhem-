import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { resolveMediaUrl } from '../../../common/utils/string.util';

export const SERVICE_TYPES = ['tour', 'hotel', 'homestay', 'vehicle'] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_STATUSES = ['draft', 'pending_review', 'active', 'rejected'] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export interface TourDetailEmbed {
  duration_days: number;
  duration_nights: number;
  max_guests: number;
}

export interface HotelDetailEmbed {
  star_rating: number | null;
  checkin_time: string;
  checkout_time: string;
}

export interface HomestayDetailEmbed {
  checkin_time: string;
  checkout_time: string;
}

export interface VehicleDetailEmbed {
  vehicle_type: string | null;
  seats: number | null;
  transmission: string | null;
  fuel_type: string | null;
  inventory: number;
}

export interface ServiceMediaEmbed {
  id: string;
  url: string;
  is_cover: boolean;
  sort_order: number;
  type: 'image' | 'video';
  created_at: Date;
}

export interface ServiceScheduleEmbed {
  id: string;
  day_number: number;
  title: string;
  description: string | null;
  activities: any[];
  meals?: any[];
  created_at: Date;
}

export type ServiceDocument = HydratedDocument<Service>;

@Schema({
  collection: 'services',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Service {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  provider_id!: string;

  @Prop({ type: Number, default: null })
  category_id!: number | null;

  @Prop({ type: Number, default: null })
  location_id!: number | null;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({ type: String, required: true, unique: true })
  slug!: string;

  @Prop({ type: String, enum: ['tour', 'hotel', 'homestay', 'vehicle'], required: true })
  type!: ServiceType;

  @Prop({
    type: String,
    enum: ['draft', 'pending_review', 'active', 'rejected'],
    default: 'pending_review',
    required: true,
  })
  status!: ServiceStatus;

  @Prop({ type: String, default: '' })
  description!: string;

  @Prop({ type: String, default: null })
  rejection_reason!: string | null;

  @Prop({ type: String, default: null })
  approval_note!: string | null;

  @Prop({ type: Number, required: true })
  base_price!: number;

  @Prop({ type: String, default: 'per_person', required: true })
  price_unit!: string;

  @Prop({ type: String, default: '' })
  address!: string;

  @Prop({ type: Number, default: null })
  latitude!: number | null;

  @Prop({ type: Number, default: null })
  longitude!: number | null;

  @Prop({ type: [String], default: [] })
  amenities!: string[];

  @Prop({ type: [String], default: [] })
  includes!: string[];

  @Prop({ type: [String], default: [] })
  excludes!: string[];

  @Prop({ type: [String], default: [] })
  tags!: string[];

  @Prop({ type: Number, default: 0, required: true })
  rating_avg!: number;

  @Prop({ type: Number, default: 0, required: true })
  total_bookings!: number;

  @Prop({ type: Boolean, default: false, required: true })
  is_popular!: boolean;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  tour_detail!: TourDetailEmbed | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  hotel_detail!: HotelDetailEmbed | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  homestay_detail!: HomestayDetailEmbed | null;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  vehicle_detail!: VehicleDetailEmbed | null;

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  media!: ServiceMediaEmbed[];

  @Prop({ type: [SchemaTypes.Mixed], default: [] })
  schedules!: ServiceScheduleEmbed[];

  @Prop({ type: Date, default: null })
  deleted_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const ServiceSchema = SchemaFactory.createForClass(Service);
ServiceSchema.index({ deleted_at: 1, status: 1, location_id: 1, category_id: 1, type: 1 });
ServiceSchema.index({ provider_id: 1, deleted_at: 1, created_at: -1 });

export function extractServiceAppends(
  service: Partial<Service>,
  roomTypes: Array<Record<string, any>> = [],
): Record<string, any> {
  const firstRoom = roomTypes[0] ?? null;
  const type = service.type;

  const duration_days = type === 'tour' ? (service.tour_detail?.duration_days ?? null) : null;
  const duration_nights = type === 'tour' ? (service.tour_detail?.duration_nights ?? null) : null;
  const max_guests =
    type === 'tour'
      ? (service.tour_detail?.max_guests ?? null)
      : type === 'homestay'
        ? (firstRoom?.capacity_adults ?? null)
        : null;
  const star_rating = type === 'hotel' ? (service.hotel_detail?.star_rating ?? null) : null;
  const checkin_time =
    type === 'hotel'
      ? (service.hotel_detail?.checkin_time ?? null)
      : type === 'homestay'
        ? (service.homestay_detail?.checkin_time ?? null)
        : null;
  const checkout_time =
    type === 'hotel'
      ? (service.hotel_detail?.checkout_time ?? null)
      : type === 'homestay'
        ? (service.homestay_detail?.checkout_time ?? null)
        : null;
  const total_bedrooms = type === 'homestay' ? (firstRoom?.total_bedrooms ?? null) : null;
  const total_bathrooms = type === 'homestay' ? (firstRoom?.total_bathrooms ?? null) : null;
  const vehicle_type = type === 'vehicle' ? (service.vehicle_detail?.vehicle_type ?? null) : null;
  const seats = type === 'vehicle' ? (service.vehicle_detail?.seats ?? null) : null;
  const transmission = type === 'vehicle' ? (service.vehicle_detail?.transmission ?? null) : null;
  const fuel_type = type === 'vehicle' ? (service.vehicle_detail?.fuel_type ?? null) : null;
  const inventory = type === 'vehicle' ? (service.vehicle_detail?.inventory ?? null) : null;

  return {
    duration_days,
    duration_nights,
    max_guests,
    star_rating,
    checkin_time,
    checkout_time,
    total_bedrooms,
    total_bathrooms,
    vehicle_type,
    seats,
    transmission,
    fuel_type,
    inventory,
  };
}

export function serializeServiceMedia(
  media: ServiceMediaEmbed,
  appUrl = '',
): Record<string, any> {
  return {
    id: media.id,
    url: resolveMediaUrl(media.url, appUrl),
    is_cover: Boolean(media.is_cover),
    sort_order: Number(media.sort_order ?? 0),
    type: media.type ?? 'image',
  };
}
