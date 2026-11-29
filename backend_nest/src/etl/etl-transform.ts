import { Int32, Long } from 'mongodb';
import {
  APPROVED_QUARANTINE_BOOKING_IDS,
  APPROVED_QUARANTINE_CODES,
  LEGACY_ANOMALOUS_RECORD,
} from '../modules/booking/quarantine.constants';
import { BookingSchema } from '../modules/booking/schemas/booking.schema';

export class EtlAbortError extends Error {
  readonly code = 'ABORT_ETL' as const;
  readonly details?: Record<string, any>;

  constructor(message: string, details?: Record<string, any>) {
    super(`ABORT_ETL: ${message}`);
    this.name = 'EtlAbortError';
    this.details = details;
  }
}

export interface PgSnapshotData {
  users: any[];
  provider_profiles: any[];
  tourist_profiles: any[];
  locations: any[];
  categories: any[];
  system_holidays: any[];
  system_settings: any[];
  services: any[];
  tour_details: any[];
  hotel_details: any[];
  homestay_details: any[];
  vehicle_details: any[];
  service_media: any[];
  service_schedules: any[];
  hotel_room_types: any[];
  service_availability: any[];
  service_upsells: any[];
  coupons: any[];
  coupon_user: any[];
  wallets: any[];
  wallet_transactions: any[];
  withdrawal_requests: any[];
  bookings: any[];
  reviews: any[];
  reports: any[];
  posts: any[];
  post_media: any[];
  post_tags: any[];
  comments: any[];
  likes: any[];
  follows: any[];
  tags: any[];
  social_profiles: any[];
  social_notifications: any[];
  conversations: any[];
  messages: any[];
  user_behaviors: any[];
  user_recommendations: any[];
  automation_logs: any[];
}

export interface EvaluatedBookings {
  validBookings: Record<string, any>[];
  quarantinedBookings: Record<string, any>[];
}

/**
 * Configures node-postgres custom parsers so PG `DATE` (1082) stays a timezone-free
 * YYYY-MM-DD string and `TIMESTAMP WITHOUT TIME ZONE` (1114) is always parsed as UTC
 * (matching stb_postgres `TimeZone=UTC` even when ETL runs on UTC+7 Windows hosts).
 */
export function configurePgTypeParsers(pgModule: {
  types: { setTypeParser: (oid: number, parser: (val: string) => any) => void };
}): void {
  // OID 1082 = DATE
  pgModule.types.setTypeParser(1082, (val: string) => val);
  // OID 1114 = TIMESTAMP WITHOUT TIME ZONE -> interpret strictly as UTC
  pgModule.types.setTypeParser(1114, (val: string) => {
    const normalized = val.includes('T') ? val : val.replace(' ', 'T');
    return new Date(`${normalized}Z`);
  });
}

export function toInt32(value: number | string, fieldName: string, recordRef: string): Int32 {
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < -2147483648 || n > 2147483647) {
    throw new EtlAbortError(`Invalid Int32 value for ${fieldName} on ${recordRef}: ${value}`);
  }
  return new Int32(n);
}

export function toNullableInt32(
  value: number | string | null | undefined,
  fieldName: string,
  recordRef: string,
): Int32 | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return toInt32(value, fieldName, recordRef);
}

export function toBsonLong(value: number | string | bigint, fieldName: string, recordRef: string): Long {
  try {
    const str = typeof value === 'bigint' ? value.toString() : String(value).trim();
    if (!/^-?\d+$/.test(str)) {
      throw new Error('non-integer string');
    }
    return Long.fromString(str);
  } catch {
    throw new EtlAbortError(`Invalid Int64/Long value for ${fieldName} on ${recordRef}: ${value}`);
  }
}

export function toNullableBsonLong(
  value: number | string | bigint | null | undefined,
  fieldName: string,
  recordRef: string,
): Long | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  return toBsonLong(value, fieldName, recordRef);
}

export function validateMoneyIntegerVnd(
  raw: unknown,
  fieldName: string,
  recordRef: string,
  options?: { allowNull?: false; allowNegative?: boolean },
): number;
export function validateMoneyIntegerVnd(
  raw: unknown,
  fieldName: string,
  recordRef: string,
  options: { allowNull: true; allowNegative?: boolean },
): number | null;
export function validateMoneyIntegerVnd(
  raw: unknown,
  fieldName: string,
  recordRef: string,
  options?: { allowNull?: boolean; allowNegative?: boolean },
): number | null {
  if (raw === null || raw === undefined || raw === '') {
    if (options?.allowNull) {
      return null;
    }
    throw new EtlAbortError(`Missing required VND amount ${fieldName} on ${recordRef}`);
  }

  const parsed = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(parsed) || !Number.isSafeInteger(parsed)) {
    throw new EtlAbortError(
      `Fractional or non-integer VND amount detected for ${fieldName} on ${recordRef}: ${String(raw)}`,
      { fieldName, recordRef, raw },
    );
  }

  if (!options?.allowNegative && parsed < 0) {
    throw new EtlAbortError(
      `Negative VND amount detected for ${fieldName} on ${recordRef}: ${parsed}`,
      { fieldName, recordRef, parsed },
    );
  }

  return parsed;
}

export function validateFloatNumber(
  raw: unknown,
  fieldName: string,
  recordRef: string,
  allowNull = false,
): number | null {
  if (raw === null || raw === undefined || raw === '') {
    if (allowNull) {
      return null;
    }
    throw new EtlAbortError(`Missing required numeric field ${fieldName} on ${recordRef}`);
  }
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(n)) {
    throw new EtlAbortError(`Invalid finite number for ${fieldName} on ${recordRef}: ${String(raw)}`);
  }
  return n;
}

export function toUtcDate(val: unknown, allowNull = true): Date | null {
  if (val === null || val === undefined || val === '') {
    if (allowNull) {
      return null;
    }
    throw new EtlAbortError('Expected non-null timestamp value.');
  }
  const dt = val instanceof Date ? val : new Date(String(val));
  if (Number.isNaN(dt.getTime())) {
    throw new EtlAbortError(`Invalid timestamp encountered during ETL: ${String(val)}`);
  }
  return dt;
}

export function toYmdDateString(val: unknown, allowNull = false): string | null {
  if (val === null || val === undefined || val === '') {
    if (allowNull) {
      return null;
    }
    throw new EtlAbortError('Expected non-null YYYY-MM-DD date string.');
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(str);
  if (!match) {
    throw new EtlAbortError(`Invalid YYYY-MM-DD date value during ETL: ${str}`);
  }
  return match[1];
}

export function parseJsonField<T>(val: unknown, fallback: T): T {
  if (val === null || val === undefined || val === '') {
    return fallback;
  }
  if (typeof val !== 'string') {
    return val as T;
  }
  try {
    return JSON.parse(val) as T;
  } catch {
    return fallback;
  }
}

export function parsePgTextArray(val: unknown): string[] {
  if (val === null || val === undefined || val === '') {
    return [];
  }
  if (Array.isArray(val)) {
    return val.map((item) => String(item));
  }
  const raw = String(val).trim();
  if (!raw || raw === '{}') {
    return [];
  }
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const parsed = parseJsonField<unknown[]>(raw, []);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  }
  if (raw.startsWith('{') && raw.endsWith('}')) {
    const inner = raw.slice(1, -1).trim();
    if (!inner) {
      return [];
    }
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    let escaping = false;
    for (let i = 0; i < inner.length; i += 1) {
      const ch = inner[i];
      if (escaping) {
        current += ch;
        escaping = false;
      } else if (ch === '\\') {
        escaping = true;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }
  return [raw];
}

export function parseNotificationData(val: unknown): Record<string, any> | null {
  if (val === null || val === undefined || val === '') {
    return null;
  }
  if (typeof val === 'object') {
    return val as Record<string, any>;
  }
  const str = String(val).trim();
  if (!str) {
    return null;
  }
  try {
    const parsed = JSON.parse(str);
    return typeof parsed === 'object' && parsed !== null ? parsed : { value: parsed };
  } catch {
    return { message: str };
  }
}

export function mapUserRow(row: any): Record<string, any> {
  const firebaseUid =
    typeof row.firebase_uid === 'string' && row.firebase_uid.trim() !== ''
      ? row.firebase_uid.trim()
      : null;
  return {
    id: String(row.id),
    firebase_uid: firebaseUid,
    email: String(row.email),
    display_name: String(row.display_name),
    avatar_url: row.avatar_url ?? null,
    role: String(row.role ?? 'tourist'),
    status: String(row.status ?? 'active'),
    social_active: Boolean(row.social_active ?? false),
    phone: row.phone ?? null,
    last_promo_sent_at: toUtcDate(row.last_promo_sent_at, true),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapProviderProfileRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    business_name: String(row.business_name),
    business_type: row.business_type ?? null,
    phone: row.phone ?? null,
    address: row.address ?? null,
    description: row.description ?? null,
    status: String(row.status ?? 'pending'),
    rejection_reason: row.rejection_reason ?? null,
    approved_by: row.approved_by ? String(row.approved_by) : null,
    approved_at: toUtcDate(row.approved_at, true),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapTouristProfileRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    name: row.name ?? null,
    phone_number: row.phone_number ?? null,
    gender: row.gender ?? null,
    date_of_birth: toYmdDateString(row.date_of_birth, true),
    nationality: row.nationality ?? null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapLocationRow(row: any): Record<string, any> {
  const ref = `locations:${row.id}`;
  return {
    id: toInt32(row.id, 'id', ref),
    name: String(row.name),
    slug: String(row.slug),
    parent_id: toNullableInt32(row.parent_id, 'parent_id', ref),
    image_url: row.image_url ?? null,
    is_popular: Boolean(row.is_popular ?? false),
    description: row.description ?? '',
    country_code: row.country_code ?? 'VN',
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapCategoryRow(row: any): Record<string, any> {
  const ref = `categories:${row.id}`;
  return {
    id: toInt32(row.id, 'id', ref),
    name: String(row.name),
    slug: String(row.slug),
    icon: row.icon ?? 'Tag',
    icon_url: row.icon_url ?? null,
    description: row.description ?? null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapSystemHolidayRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    date: toYmdDateString(row.date, false)!,
    name: String(row.name),
    type: String(row.type ?? 'national_holiday'),
    description: row.description ?? null,
    is_block_booking: Boolean(row.is_block_booking ?? false),
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapSystemSettingRow(row: any): Record<string, any> {
  return {
    key: String(row.key),
    value: row.value != null ? String(row.value) : '',
    type: String(row.type ?? 'string'),
    description: row.description ?? null,
    updated_by: row.updated_by ? String(row.updated_by) : null,
    updated_at: toUtcDate(row.updated_at, true) ?? new Date('2026-10-31T00:00:00.000Z'),
  };
}

export function buildServiceDocuments(snapshot: PgSnapshotData): Record<string, any>[] {
  const tourByService = new Map<string, any>();
  for (const t of snapshot.tour_details) {
    tourByService.set(String(t.service_id), t);
  }
  const hotelByService = new Map<string, any>();
  for (const h of snapshot.hotel_details) {
    hotelByService.set(String(h.service_id), h);
  }
  const homestayByService = new Map<string, any>();
  for (const hm of snapshot.homestay_details) {
    homestayByService.set(String(hm.service_id), hm);
  }
  const vehicleByService = new Map<string, any>();
  for (const v of snapshot.vehicle_details) {
    vehicleByService.set(String(v.service_id), v);
  }

  const mediaByService = new Map<string, any[]>();
  for (const m of snapshot.service_media) {
    const sid = String(m.service_id);
    const list = mediaByService.get(sid) ?? [];
    list.push(m);
    mediaByService.set(sid, list);
  }

  const schedulesByService = new Map<string, any[]>();
  for (const s of snapshot.service_schedules) {
    const sid = String(s.service_id);
    const list = schedulesByService.get(sid) ?? [];
    list.push(s);
    schedulesByService.set(sid, list);
  }

  return snapshot.services.map((row) => {
    const sid = String(row.id);
    const ref = `services:${sid}`;

    const tour = tourByService.get(sid);
    const hotel = hotelByService.get(sid);
    const homestay = homestayByService.get(sid);
    const vehicle = vehicleByService.get(sid);

    const mediaRows = (mediaByService.get(sid) ?? []).slice().sort((a, b) => {
      const sortDiff = Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0);
      if (sortDiff !== 0) {
        return sortDiff;
      }
      return (toUtcDate(a.created_at)?.getTime() ?? 0) - (toUtcDate(b.created_at)?.getTime() ?? 0);
    });

    const scheduleRows = (schedulesByService.get(sid) ?? [])
      .slice()
      .sort((a, b) => Number(a.day_number) - Number(b.day_number));

    return {
      id: sid,
      provider_id: String(row.provider_id),
      category_id: toNullableInt32(row.category_id, 'category_id', ref),
      location_id: toNullableInt32(row.location_id, 'location_id', ref),
      name: String(row.name),
      slug: String(row.slug),
      type: String(row.type),
      status: String(row.status ?? 'pending_review'),
      description: row.description ?? '',
      rejection_reason: row.rejection_reason ?? null,
      approval_note: row.approval_note ?? null,
      base_price: validateMoneyIntegerVnd(row.base_price, 'base_price', ref),
      price_unit: row.price_unit ?? 'per_person',
      address: row.address ?? '',
      latitude: validateFloatNumber(row.latitude, 'latitude', ref, true),
      longitude: validateFloatNumber(row.longitude, 'longitude', ref, true),
      amenities: parseJsonField<any[]>(row.amenities, []),
      includes: parseJsonField<any[]>(row.includes, []),
      excludes: parseJsonField<any[]>(row.excludes, []),
      tags: parsePgTextArray(row.tags),
      rating_avg: validateFloatNumber(row.rating_avg ?? 0, 'rating_avg', ref, false)!,
      total_bookings: Number(row.total_bookings ?? 0),
      is_popular: false,
      tour_detail: tour
        ? {
            duration_days: Number(tour.duration_days),
            duration_nights: Number(tour.duration_nights),
            max_guests: Number(tour.max_guests),
          }
        : null,
      hotel_detail: hotel
        ? {
            star_rating: hotel.star_rating != null ? Number(hotel.star_rating) : null,
            checkin_time: String(hotel.checkin_time),
            checkout_time: String(hotel.checkout_time),
          }
        : null,
      homestay_detail: homestay
        ? {
            checkin_time: String(homestay.checkin_time),
            checkout_time: String(homestay.checkout_time),
          }
        : null,
      vehicle_detail: vehicle
        ? {
            vehicle_type: vehicle.vehicle_type ?? null,
            seats: vehicle.seats != null ? Number(vehicle.seats) : null,
            transmission: vehicle.transmission ?? null,
            fuel_type: vehicle.fuel_type ?? null,
            inventory: Number(vehicle.inventory ?? 1),
          }
        : null,
      media: mediaRows.map((m) => ({
        id: String(m.id),
        url: String(m.url),
        is_cover: Boolean(m.is_cover ?? false),
        sort_order: Number(m.sort_order ?? 0),
        type: (m.type ?? 'image') as 'image' | 'video',
        created_at: toUtcDate(m.created_at, false)!,
      })),
      schedules: scheduleRows.map((s) => ({
        id: String(s.id),
        day_number: Number(s.day_number),
        title: String(s.title),
        description: s.description ?? null,
        activities: parseJsonField<any[]>(s.activities, []),
        meals: [],
        created_at: toUtcDate(s.created_at, false)!,
      })),
      deleted_at: toUtcDate(row.deleted_at, true),
      created_at: toUtcDate(row.created_at, false)!,
      updated_at: toUtcDate(row.updated_at, true),
    };
  });
}

export function mapHotelRoomTypeRow(row: any): Record<string, any> {
  const ref = `hotel_room_types:${row.id}`;
  return {
    id: String(row.id),
    service_id: String(row.service_id),
    name: String(row.name),
    rank: String(row.rank ?? 'standard'),
    description: row.description ?? null,
    base_price: validateMoneyIntegerVnd(row.base_price, 'base_price', ref),
    inventory: Number(row.inventory ?? 1),
    total_bedrooms: Number(row.total_bedrooms ?? 1),
    total_bathrooms: Number(row.total_bathrooms ?? 1),
    capacity_adults: Number(row.capacity_adults ?? 2),
    amenities: parseJsonField<any[]>(row.amenities, []),
    images: parseJsonField<any[]>(row.images, []),
    status: String(row.status ?? 'active'),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapServiceAvailabilityRow(row: any, fallbackTimestamp: Date): Record<string, any> {
  const ref = `service_availability:${row.id}`;
  return {
    id: String(row.id),
    service_id: String(row.service_id),
    available_date: toYmdDateString(row.available_date, false)!,
    total_slots: Number(row.total_slots ?? 0),
    booked_slots: Number(row.booked_slots ?? 0),
    price_override: validateMoneyIntegerVnd(row.price_override, 'price_override', ref, {
      allowNull: true,
    }),
    is_blocked: Boolean(row.is_blocked ?? false),
    block_reason: row.block_reason ?? null,
    block_type: row.block_type ?? null,
    created_at: row.created_at ? toUtcDate(row.created_at, false)! : fallbackTimestamp,
    updated_at: row.updated_at ? toUtcDate(row.updated_at, false)! : fallbackTimestamp,
  };
}

export function mapServiceUpsellRow(row: any): Record<string, any> {
  const ref = `service_upsells:${row.id}`;
  return {
    id: toBsonLong(row.id, 'id', ref),
    provider_id: String(row.provider_id),
    trigger_service_id: String(row.trigger_service_id),
    trigger_room_type_id: row.trigger_room_type_id ? String(row.trigger_room_type_id) : null,
    trigger_quantity: Number(row.trigger_quantity ?? 1),
    target_service_id: row.target_service_id ? String(row.target_service_id) : null,
    target_room_type_id: row.target_room_type_id ? String(row.target_room_type_id) : null,
    upsell_price_adjustment: validateMoneyIntegerVnd(
      row.upsell_price_adjustment ?? 0,
      'upsell_price_adjustment',
      ref,
      { allowNegative: true },
    ),
    perk_service_id: row.perk_service_id ? String(row.perk_service_id) : null,
    perk_discount_percent: Number(row.perk_discount_percent ?? 0),
    is_active: Boolean(row.is_active ?? true),
    description: row.description ?? null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapCouponRow(row: any): Record<string, any> {
  const ref = `coupons:${row.id}`;
  const couponType = String(row.type);
  const discountValue =
    couponType === 'percent'
      ? validateFloatNumber(row.discount_value, 'discount_value', ref, false)!
      : validateMoneyIntegerVnd(row.discount_value, 'discount_value', ref);

  if (couponType === 'percent' && (discountValue < 0 || discountValue > 100)) {
    throw new EtlAbortError(`Invalid percentage coupon value on ${ref}: ${discountValue}`);
  }

  return {
    id: String(row.id),
    code: String(row.code),
    type: couponType,
    discount_value: discountValue,
    min_order_amount: validateMoneyIntegerVnd(row.min_order_amount ?? 0, 'min_order_amount', ref),
    max_discount: validateMoneyIntegerVnd(row.max_discount, 'max_discount', ref, {
      allowNull: true,
    }),
    usage_limit: row.usage_limit != null ? Number(row.usage_limit) : null,
    used_count: Number(row.used_count ?? 0),
    per_user_limit: row.per_user_limit != null ? Number(row.per_user_limit) : null,
    valid_from: toUtcDate(row.valid_from, true),
    valid_until: toUtcDate(row.valid_until, true),
    is_public: Boolean(row.is_public ?? true),
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function mapCouponUserRow(row: any): Record<string, any> {
  const isUsed = Boolean(row.is_used ?? false);
  return {
    id: String(row.id),
    coupon_id: String(row.coupon_id),
    user_id: String(row.user_id),
    is_used: isUsed,
    usage_count: row.usage_count != null ? Number(row.usage_count) : isUsed ? 1 : 0,
    used_at: toUtcDate(row.used_at, true),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapWalletRow(row: any): Record<string, any> {
  const ref = `wallets:${row.id}`;
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    balance: validateMoneyIntegerVnd(row.balance ?? 0, 'balance', ref),
    escrow_balance: validateMoneyIntegerVnd(row.escrow_balance ?? 0, 'escrow_balance', ref),
    locked_balance: validateMoneyIntegerVnd(row.locked_balance ?? 0, 'locked_balance', ref),
    currency: String(row.currency ?? 'VND'),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function evaluateBookingsForEtl(
  bookingRows: any[],
  walletTxBookingIds: Set<string>,
  quarantinedAt = new Date(),
): EvaluatedBookings {
  const validBookings: Record<string, any>[] = [];
  const quarantinedBookings: Record<string, any>[] = [];

  for (const row of bookingRows) {
    const id = String(row.id);
    const code = String(row.booking_code);
    const ref = `bookings:${code}(${id})`;

    const unitPrice = validateMoneyIntegerVnd(row.unit_price, 'unit_price', ref);
    const subtotal = validateMoneyIntegerVnd(row.subtotal, 'subtotal', ref);
    const discountAmount = validateMoneyIntegerVnd(row.discount_amount ?? 0, 'discount_amount', ref);
    const totalAmount = validateMoneyIntegerVnd(row.total_amount, 'total_amount', ref);
    const depositAmount = validateMoneyIntegerVnd(row.deposit_amount, 'deposit_amount', ref, {
      allowNull: true,
    });
    const remainingAmount = validateMoneyIntegerVnd(row.remaining_amount, 'remaining_amount', ref, {
      allowNull: true,
    });

    const isApprovedQuarantine =
      (APPROVED_QUARANTINE_CODES as readonly string[]).includes(code) ||
      (APPROVED_QUARANTINE_BOOKING_IDS as readonly string[]).includes(id);

    const hasWalletTx = walletTxBookingIds.has(id);
    const hasPaymentTimestamp =
      row.paid_at != null || row.deposit_paid_at != null || row.remaining_paid_at != null;

    if (isApprovedQuarantine) {
      if (
        hasWalletTx ||
        hasPaymentTimestamp ||
        String(row.payment_status) !== 'pending' ||
        String(row.status) !== 'pending'
      ) {
        throw new EtlAbortError(
          `Whitelisted quarantine booking ${ref} unexpectedly shows payment evidence.`,
          { id, code, hasWalletTx, hasPaymentTimestamp, payment_status: row.payment_status },
        );
      }

      quarantinedBookings.push({
        id,
        booking_code: code,
        user_id: String(row.user_id),
        service_id: String(row.service_id),
        provider_id: String(row.provider_id),
        payment_type: row.payment_type ?? null,
        payment_status: String(row.payment_status ?? 'pending'),
        status: String(row.status ?? 'pending'),
        total_amount: totalAmount,
        deposit_amount: depositAmount,
        remaining_amount: remainingAmount,
        anomaly_reason: LEGACY_ANOMALOUS_RECORD,
        quarantined_at: quarantinedAt,
        raw_record: {
          ...row,
          unit_price: unitPrice,
          subtotal,
          discount_amount: discountAmount,
          total_amount: totalAmount,
          deposit_amount: depositAmount,
          remaining_amount: remainingAmount,
          quarantine_gate:
            code === APPROVED_QUARANTINE_CODES[0] ? 'GATE_C_PREAPPROVED' : 'GATE_C1_C2_APPROVED',
        },
      });
      continue;
    }

    // Strict financial consistency gate for non-quarantined bookings
    if (subtotal - discountAmount !== totalAmount) {
      throw new EtlAbortError(
        `Subtotal arithmetic mismatch on ${ref}: subtotal(${subtotal}) - discount(${discountAmount}) != total(${totalAmount})`,
        { id, code, subtotal, discountAmount, totalAmount },
      );
    }

    const paymentType = row.payment_type ?? null;
    if (paymentType === 'full_100' || paymentType === 'deposit_30') {
      if (depositAmount === null || remainingAmount === null) {
        throw new EtlAbortError(
          `Non-whitelisted booking ${ref} has payment_type='${paymentType}' with null deposit/remaining amounts.`,
        );
      }
      if (depositAmount + remainingAmount !== totalAmount) {
        throw new EtlAbortError(
          `Unwhitelisted deposit+remaining anomaly on ${ref}: ${depositAmount}+${remainingAmount} != ${totalAmount}`,
          { id, code, depositAmount, remainingAmount, totalAmount },
        );
      }
    } else if (paymentType === null) {
      if (depositAmount !== null || remainingAmount !== null || hasPaymentTimestamp) {
        throw new EtlAbortError(
          `Non-whitelisted booking ${ref} has payment_type=null but non-null payment split or timestamps.`,
        );
      }
    } else {
      throw new EtlAbortError(`Unsupported payment_type '${paymentType}' on ${ref}`);
    }

    const paymentStatus = String(row.payment_status ?? 'pending');
    const status = String(row.status ?? 'pending');
    let escrowHeld = 0;
    if (paymentStatus === 'paid' && !['completed', 'cancelled'].includes(status)) {
      escrowHeld =
        row.remaining_paid_at != null ? totalAmount : (depositAmount ?? totalAmount);
    }

    const bookingDoc = {
      id,
      booking_code: code,
      user_id: String(row.user_id),
      service_id: String(row.service_id),
      provider_id: String(row.provider_id),
      room_type_id: row.room_type_id ? String(row.room_type_id) : null,
      quantity: row.quantity != null ? Number(row.quantity) : 1,
      check_in_date: toYmdDateString(row.check_in_date, false)!,
      check_out_date: toYmdDateString(row.check_out_date, true),
      num_adults: Number(row.num_adults ?? 1),
      num_children: Number(row.num_children ?? 0),
      unit_price: unitPrice,
      subtotal,
      discount_amount: discountAmount,
      coupon_id: row.coupon_id ? String(row.coupon_id) : null,
      coupon_code: row.coupon_code ?? null,
      coupon_refunded: false,
      inventory_restored: status === 'cancelled',
      total_amount: totalAmount,
      deposit_amount: depositAmount,
      remaining_amount: remainingAmount,
      escrow_held: escrowHeld,
      status,
      payment_status: paymentStatus,
      payment_method: row.payment_method ?? null,
      payment_type: paymentType,
      remaining_payment_method: row.remaining_payment_method ?? null,
      paid_at: toUtcDate(row.paid_at, true),
      deposit_paid_at: toUtcDate(row.deposit_paid_at, true),
      remaining_paid_at: toUtcDate(row.remaining_paid_at, true),
      cancelled_at: toUtcDate(row.cancelled_at, true),
      cancel_reason: row.cancel_reason ?? null,
      tourist_check_in_at: toUtcDate(row.tourist_check_in_at, true),
      is_checked_in: Boolean(row.is_checked_in ?? false),
      checked_in_at: toUtcDate(row.checked_in_at, true),
      checked_out_at: toUtcDate(row.checked_out_at, true),
      contact_name: String(row.contact_name),
      contact_phone: String(row.contact_phone),
      contact_email: row.contact_email ?? null,
      special_requests: row.special_requests ?? null,
      affiliate_post_id: row.affiliate_post_id ? String(row.affiliate_post_id) : null,
      upgraded_from_booking_id: null,
      last_reminded_at: toUtcDate(row.last_reminded_at, true),
      review_requested_at: toUtcDate(row.review_requested_at, true),
      is_abandoned_reminder_sent: Boolean(row.is_abandoned_reminder_sent ?? false),
      is_review_request_sent: Boolean(row.is_review_request_sent ?? false),
      created_at: toUtcDate(row.created_at, false)!,
      updated_at: toUtcDate(row.updated_at, true),
    };

    // Validate against Nest BookingSchema paths defensively before DB write
    const schemaCheckError = BookingSchema.path('deposit_amount') ? null : 'missing';
    if (schemaCheckError) {
      throw new EtlAbortError('BookingSchema sanity check failed.');
    }

    validBookings.push(bookingDoc);
  }

  return { validBookings, quarantinedBookings };
}

export function mapWalletTransactionRow(row: any): Record<string, any> {
  const ref = `wallet_transactions:${row.id}`;
  return {
    id: String(row.id),
    wallet_id: String(row.wallet_id),
    booking_id: row.booking_id ? String(row.booking_id) : null,
    type: String(row.type),
    amount: validateMoneyIntegerVnd(row.amount, 'amount', ref, { allowNegative: true }),
    balance_before: validateMoneyIntegerVnd(row.balance_before, 'balance_before', ref, {
      allowNegative: false,
    }),
    balance_after: validateMoneyIntegerVnd(row.balance_after, 'balance_after', ref, {
      allowNegative: false,
    }),
    note: row.note ?? null,
    momo_trans_id: row.momo_trans_id ?? null,
    momo_result_code: row.momo_result_code != null ? Number(row.momo_result_code) : null,
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function mapWithdrawalRequestRow(row: any): Record<string, any> {
  const ref = `withdrawal_requests:${row.id}`;
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    amount: validateMoneyIntegerVnd(row.amount, 'amount', ref),
    bank_name: String(row.bank_name),
    bank_account_number: String(row.bank_account_number),
    bank_account_name: String(row.bank_account_name),
    status: String(row.status ?? 'pending'),
    admin_note: row.admin_note ?? null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapReviewRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    booking_id: row.booking_id ? String(row.booking_id) : null,
    service_id: String(row.service_id),
    user_id: String(row.user_id),
    rating: Number(row.rating),
    rating_cleanliness: row.rating_cleanliness != null ? Number(row.rating_cleanliness) : null,
    rating_service: row.rating_service != null ? Number(row.rating_service) : null,
    rating_value: row.rating_value != null ? Number(row.rating_value) : null,
    content: row.content ?? null,
    images: parsePgTextArray(row.images),
    is_verified: Boolean(row.is_verified ?? false),
    provider_reply: row.provider_reply ?? null,
    provider_reply_at: toUtcDate(row.provider_reply_at, true),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapReportRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    reporter_id: String(row.reporter_id),
    post_id: row.post_id ? String(row.post_id) : null,
    service_id: row.service_id ? String(row.service_id) : null,
    type: String(row.type),
    status: String(row.status ?? 'pending'),
    description: row.description ?? null,
    reviewed_by: row.reviewed_by ? String(row.reviewed_by) : null,
    reviewed_at: toUtcDate(row.reviewed_at, true),
    resolution_note: row.resolution_note ?? null,
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function mapSocialProfileRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    username: String(row.username),
    bio: row.bio ?? null,
    cover_photo_url: row.cover_photo_url ?? null,
    website_url: row.website_url ?? null,
    is_verified: Boolean(row.is_verified ?? false),
    followers_count: Number(row.followers_count ?? 0),
    following_count: Number(row.following_count ?? 0),
    posts_count: Number(row.posts_count ?? 0),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapTagRow(row: any): Record<string, any> {
  return {
    id: toBsonLong(row.id, 'id', `tags:${row.id}`),
    name: String(row.name),
    display_name: String(row.display_name),
    type: String(row.type ?? 'category'),
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function buildPostDocuments(snapshot: PgSnapshotData): Record<string, any>[] {
  const mediaByPost = new Map<string, any[]>();
  for (const m of snapshot.post_media) {
    const pid = String(m.post_id);
    const list = mediaByPost.get(pid) ?? [];
    list.push(m);
    mediaByPost.set(pid, list);
  }

  const tagIdsByPost = new Map<string, Long[]>();
  for (const pt of snapshot.post_tags) {
    const pid = String(pt.post_id);
    const list = tagIdsByPost.get(pid) ?? [];
    list.push(toBsonLong(pt.tag_id, 'tag_id', `post_tags:${pid}`));
    tagIdsByPost.set(pid, list);
  }

  return snapshot.posts.map((row) => {
    const pid = String(row.id);
    const mediaRows = (mediaByPost.get(pid) ?? []).slice().sort((a, b) => {
      const orderDiff = Number(a.order ?? 0) - Number(b.order ?? 0);
      if (orderDiff !== 0) {
        return orderDiff;
      }
      return (toUtcDate(a.created_at)?.getTime() ?? 0) - (toUtcDate(b.created_at)?.getTime() ?? 0);
    });
    const tagIds = (tagIdsByPost.get(pid) ?? [])
      .slice()
      .sort((a, b) => (a.lessThan(b) ? -1 : a.greaterThan(b) ? 1 : 0));

    return {
      id: pid,
      user_id: String(row.user_id),
      content: row.content ?? null,
      location_id: toNullableInt32(row.location_id, 'location_id', `posts:${pid}`),
      service_id: row.service_id ? String(row.service_id) : null,
      visibility: String(row.visibility ?? 'public'),
      likes_count: Number(row.likes_count ?? 0),
      comments_count: Number(row.comments_count ?? 0),
      media: mediaRows.map((m) => ({
        id: String(m.id),
        url: String(m.url),
        type: String(m.type ?? 'image'),
        order: Number(m.order ?? 0),
        created_at: toUtcDate(m.created_at, false)!,
      })),
      tag_ids: tagIds,
      deleted_at: toUtcDate(row.deleted_at, true),
      created_at: toUtcDate(row.created_at, false)!,
      updated_at: toUtcDate(row.updated_at, true),
    };
  });
}

export function mapCommentRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    post_id: String(row.post_id),
    user_id: String(row.user_id),
    content: String(row.content),
    service_id: row.service_id ? String(row.service_id) : null,
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapLikeRow(row: any): Record<string, any> {
  return {
    id: toBsonLong(row.id, 'id', `likes:${row.id}`),
    user_id: String(row.user_id),
    post_id: String(row.post_id),
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function mapFollowRow(row: any): Record<string, any> {
  return {
    id: toBsonLong(row.id, 'id', `follows:${row.id}`),
    follower_id: String(row.follower_id),
    following_id: String(row.following_id),
    created_at: toUtcDate(row.created_at, false)!,
  };
}

export function mapSocialNotificationRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    sender_id: String(row.sender_id),
    type: String(row.type),
    post_id: row.post_id ? String(row.post_id) : null,
    comment_id: row.comment_id ? String(row.comment_id) : null,
    data: parseNotificationData(row.data),
    is_read: Boolean(row.is_read ?? false),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapConversationRow(row: any): Record<string, any> {
  const rawOne = String(row.user_one);
  const rawTwo = String(row.user_two);
  const [userOne, userTwo] = rawOne <= rawTwo ? [rawOne, rawTwo] : [rawTwo, rawOne];
  return {
    id: String(row.id),
    user_one: userOne,
    user_two: userTwo,
    last_message_at: toUtcDate(row.last_message_at, true),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapMessageRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    conversation_id: String(row.conversation_id),
    sender_id: String(row.sender_id),
    content: String(row.content),
    is_read: Boolean(row.is_read ?? false),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapUserBehaviorRow(row: any): Record<string, any> {
  const ref = `user_behaviors:${row.id}`;
  return {
    id: toBsonLong(row.id, 'id', ref),
    user_id: String(row.user_id),
    action_type: String(row.action_type),
    post_id: row.post_id ? String(row.post_id) : null,
    tag_id: toNullableBsonLong(row.tag_id, 'tag_id', ref),
    location_id: toNullableInt32(row.location_id, 'location_id', ref),
    service_id: row.service_id ? String(row.service_id) : null,
    service_type: row.service_type ? String(row.service_type) : null,
    metadata: parseJsonField<Record<string, any> | null>(row.metadata, null),
    // Affinity score is a non-monetary float (e.g. 116.60, 151.40)
    score: validateFloatNumber(row.score ?? 0, 'score', ref, false)!,
    tags: parseJsonField<any[]>(row.tags, []),
    is_pending: Boolean(row.is_pending ?? false),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}

export function mapUserRecommendationRow(row: any): Record<string, any> {
  const ref = `user_recommendations:${row.user_id}`;
  return {
    user_id: String(row.user_id),
    location_id: toNullableInt32(row.location_id, 'location_id', ref),
    suggested_services: parseJsonField<any[]>(row.suggested_services, []),
    last_anchor_type: row.last_anchor_type ? String(row.last_anchor_type) : null,
    updated_at: toUtcDate(row.updated_at, true) ?? new Date('2026-10-31T00:00:00.000Z'),
  };
}

export function mapAutomationLogRow(row: any): Record<string, any> {
  return {
    id: String(row.id),
    user_id: row.user_id ? String(row.user_id) : null,
    email: String(row.email),
    display_name: String(row.display_name),
    campaign_type: String(row.campaign_type),
    service_name: row.service_name ?? null,
    status: String(row.status ?? 'success'),
    metadata: parseJsonField<Record<string, any> | null>(row.metadata, null),
    created_at: toUtcDate(row.created_at, false)!,
    updated_at: toUtcDate(row.updated_at, true),
  };
}
