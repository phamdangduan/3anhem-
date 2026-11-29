import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const BOOKING_STATUSES = ['pending', 'confirmed', 'ongoing', 'completed', 'cancelled'] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'paid', 'refunded', 'failed'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ['momo', 'vnpay', 'banking', 'sepay', 'wallet'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_TYPES = ['full_100', 'deposit_30'] as const;
export type PaymentType = (typeof PAYMENT_TYPES)[number];

export const REMAINING_PAYMENT_METHODS = ['cash', 'sepay', 'wallet'] as const;
export type RemainingPaymentMethod = (typeof REMAINING_PAYMENT_METHODS)[number];

export type BookingDocument = HydratedDocument<Booking>;

@Schema({
  collection: 'bookings',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Booking {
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
  room_type_id!: string | null;

  @Prop({ type: Number, default: 1, required: true })
  quantity!: number;

  @Prop({ type: String, required: true })
  check_in_date!: string;

  @Prop({ type: String, default: null })
  check_out_date!: string | null;

  @Prop({ type: Number, default: 1, required: true })
  num_adults!: number;

  @Prop({ type: Number, default: 0, required: true })
  num_children!: number;

  @Prop({ type: Number, required: true })
  unit_price!: number;

  @Prop({ type: Number, required: true })
  subtotal!: number;

  @Prop({ type: Number, default: 0, required: true })
  discount_amount!: number;

  @Prop({ type: String, default: null })
  coupon_id!: string | null;

  @Prop({ type: String, default: null })
  coupon_code!: string | null;

  @Prop({ type: Boolean, default: false, required: true })
  coupon_refunded!: boolean;

  @Prop({ type: Boolean, default: false, required: true })
  inventory_restored!: boolean;

  @Prop({ type: Number, required: true })
  total_amount!: number;

  @Prop({ type: Number, default: null })
  deposit_amount!: number | null;

  @Prop({ type: Number, default: null })
  remaining_amount!: number | null;

  @Prop({ type: Number, default: 0, required: true })
  escrow_held!: number;

  @Prop({ type: String, default: 'pending', enum: [...BOOKING_STATUSES], required: true })
  status!: BookingStatus;

  @Prop({ type: String, default: 'pending', enum: [...PAYMENT_STATUSES], required: true })
  payment_status!: PaymentStatus;

  @Prop({ type: String, default: null })
  payment_method!: PaymentMethod | null;

  @Prop({ type: String, default: null })
  payment_type!: PaymentType | null;

  @Prop({ type: String, default: null })
  remaining_payment_method!: RemainingPaymentMethod | null;

  @Prop({ type: Date, default: null })
  paid_at!: Date | null;

  @Prop({ type: Date, default: null })
  deposit_paid_at!: Date | null;

  @Prop({ type: Date, default: null })
  remaining_paid_at!: Date | null;

  @Prop({ type: Date, default: null })
  cancelled_at!: Date | null;

  @Prop({ type: String, default: null })
  cancel_reason!: string | null;

  @Prop({ type: Date, default: null })
  tourist_check_in_at!: Date | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_checked_in!: boolean;

  @Prop({ type: Date, default: null })
  checked_in_at!: Date | null;

  @Prop({ type: Date, default: null })
  checked_out_at!: Date | null;

  @Prop({ type: String, required: true })
  contact_name!: string;

  @Prop({ type: String, required: true })
  contact_phone!: string;

  @Prop({ type: String, default: null })
  contact_email!: string | null;

  @Prop({ type: String, default: null })
  special_requests!: string | null;

  @Prop({ type: String, default: null })
  affiliate_post_id!: string | null;

  @Prop({ type: String, default: null })
  upgraded_from_booking_id!: string | null;

  @Prop({ type: Date, default: null })
  last_reminded_at!: Date | null;

  @Prop({ type: Date, default: null })
  review_requested_at!: Date | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_abandoned_reminder_sent!: boolean;

  @Prop({ type: Boolean, default: false, required: true })
  is_review_request_sent!: boolean;

  created_at?: Date;
  updated_at?: Date;
}

export const BookingSchema = SchemaFactory.createForClass(Booking);
BookingSchema.index({ user_id: 1, created_at: -1 });
BookingSchema.index({ provider_id: 1, status: 1, created_at: -1 });
BookingSchema.index({ service_id: 1, check_in_date: 1 });

export function serializeBookingBase(doc: Partial<Booking>): Record<string, any> {
  return {
    id: doc.id,
    booking_code: doc.booking_code,
    user_id: doc.user_id,
    service_id: doc.service_id,
    provider_id: doc.provider_id,
    room_type_id: doc.room_type_id ?? null,
    quantity: Number(doc.quantity ?? 1),
    check_in_date: doc.check_in_date ?? null,
    check_out_date: doc.check_out_date ?? null,
    num_adults: Number(doc.num_adults ?? 1),
    num_children: Number(doc.num_children ?? 0),
    unit_price: Number(doc.unit_price ?? 0),
    subtotal: Number(doc.subtotal ?? 0),
    discount_amount: Number(doc.discount_amount ?? 0),
    coupon_id: doc.coupon_id ?? null,
    coupon_code: doc.coupon_code ?? null,
    total_amount: Number(doc.total_amount ?? 0),
    deposit_amount:
      doc.deposit_amount !== null && doc.deposit_amount !== undefined
        ? Number(doc.deposit_amount)
        : null,
    remaining_amount:
      doc.remaining_amount !== null && doc.remaining_amount !== undefined
        ? Number(doc.remaining_amount)
        : null,
    escrow_held: Number(doc.escrow_held ?? 0),
    status: doc.status ?? 'pending',
    payment_status: doc.payment_status ?? 'pending',
    payment_method: doc.payment_method ?? null,
    payment_type: doc.payment_type ?? null,
    remaining_payment_method: doc.remaining_payment_method ?? null,
    paid_at: toIsoTimestamp(doc.paid_at),
    deposit_paid_at: toIsoTimestamp(doc.deposit_paid_at),
    remaining_paid_at: toIsoTimestamp(doc.remaining_paid_at),
    cancelled_at: toIsoTimestamp(doc.cancelled_at),
    cancel_reason: doc.cancel_reason ?? null,
    tourist_check_in_at: toIsoTimestamp(doc.tourist_check_in_at),
    is_checked_in: Boolean(doc.is_checked_in),
    checked_in_at: toIsoTimestamp(doc.checked_in_at),
    checked_out_at: toIsoTimestamp(doc.checked_out_at),
    contact_name: doc.contact_name,
    contact_phone: doc.contact_phone,
    contact_email: doc.contact_email ?? null,
    special_requests: doc.special_requests ?? null,
    affiliate_post_id: doc.affiliate_post_id ?? null,
    upgraded_from_booking_id: doc.upgraded_from_booking_id ?? null,
    created_at: toIsoTimestamp(doc.created_at),
    updated_at: toIsoTimestamp(doc.updated_at),
  };
}
