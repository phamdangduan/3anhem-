import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const HOLIDAY_TYPES = [
  'national_holiday',
  'national_mourning',
  'emergency',
  'other',
] as const;

export type HolidayType = (typeof HOLIDAY_TYPES)[number];

export const HOLIDAY_TYPE_LABELS: Record<HolidayType, string> = {
  national_holiday: 'Ngày lễ quốc gia',
  national_mourning: 'Quốc tang',
  emergency: 'Khẩn cấp',
  other: 'Khác',
};

export type SystemHolidayDocument = HydratedDocument<SystemHoliday>;

@Schema({
  collection: 'system_holidays',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class SystemHoliday {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  // Canonical YYYY-MM-DD date string matching PostgreSQL DATE & FE calendar equality checks
  @Prop({ type: String, required: true, unique: true })
  date!: string;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({
    type: String,
    enum: ['national_holiday', 'national_mourning', 'emergency', 'other'],
    default: 'national_holiday',
    required: true,
  })
  type!: HolidayType;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_block_booking!: boolean;

  @Prop({ type: String, default: null })
  created_by!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const SystemHolidaySchema = SchemaFactory.createForClass(SystemHoliday);

export function formatHolidayDate(date: string | Date): string {
  if (date instanceof Date) {
    return date.toISOString().slice(0, 10);
  }
  return String(date).slice(0, 10);
}

export function serializeAdminHoliday(holiday: Partial<SystemHoliday>): Record<string, any> {
  const type = (holiday.type ?? 'other') as HolidayType;
  return {
    id: holiday.id,
    date: holiday.date ? formatHolidayDate(holiday.date) : null,
    name: holiday.name,
    type,
    type_label: HOLIDAY_TYPE_LABELS[type] ?? type,
    description: holiday.description ?? null,
    is_block_booking: Boolean(holiday.is_block_booking),
    created_at: toIsoTimestamp(holiday.created_at),
  };
}

export function serializePublicHoliday(holiday: Partial<SystemHoliday>): Record<string, any> {
  return {
    id: holiday.id,
    date: holiday.date ? formatHolidayDate(holiday.date) : null,
    name: holiday.name,
    type: holiday.type,
    description: holiday.description ?? null,
    is_block_booking: Boolean(holiday.is_block_booking),
  };
}
