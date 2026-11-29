import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export const REPORT_TYPES = ['spam', 'fraud', 'inappropriate', 'misleading'] as const;
export type ReportType = (typeof REPORT_TYPES)[number];

export const REPORT_STATUSES = ['pending', 'resolved', 'dismissed'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export type ReportDocument = HydratedDocument<Report>;

@Schema({
  collection: 'reports',
  versionKey: false,
  // Matches Laravel Report::$timestamps = false (created_at only, no updated_at column in PG)
  timestamps: { createdAt: 'created_at', updatedAt: false },
})
export class Report {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, required: true })
  reporter_id!: string;

  @Prop({ type: String, default: null })
  post_id!: string | null;

  @Prop({ type: String, default: null })
  service_id!: string | null;

  @Prop({ type: String, enum: [...REPORT_TYPES], required: true })
  type!: ReportType;

  @Prop({ type: String, enum: [...REPORT_STATUSES], default: 'pending', required: true })
  status!: ReportStatus;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({ type: String, default: null })
  reviewed_by!: string | null;

  @Prop({ type: Date, default: null })
  reviewed_at!: Date | null;

  @Prop({ type: String, default: null })
  resolution_note!: string | null;

  created_at?: Date;
}

export const ReportSchema = SchemaFactory.createForClass(Report);

ReportSchema.index({ status: 1, type: 1, created_at: -1 });
ReportSchema.index({ created_at: -1 });
ReportSchema.index({ reporter_id: 1 });
ReportSchema.index({ service_id: 1 });

export function serializeReport(
  report: Partial<Report> & {
    reporter?: Record<string, any> | null;
    reviewer?: Record<string, any> | null;
    service?: Record<string, any> | null;
  },
): Record<string, any> {
  const out: Record<string, any> = {
    id: report.id,
    reporter_id: report.reporter_id,
    post_id: report.post_id ?? null,
    service_id: report.service_id ?? null,
    type: report.type,
    status: report.status ?? 'pending',
    description: report.description ?? null,
    reviewed_by: report.reviewed_by ?? null,
    reviewed_at: toIsoTimestamp(report.reviewed_at),
    resolution_note: report.resolution_note ?? null,
    created_at: toIsoTimestamp(report.created_at),
  };

  if ('reporter' in report) {
    out.reporter = report.reporter ?? null;
  }
  if ('reviewer' in report) {
    out.reviewer = report.reviewer ?? null;
  }
  if ('service' in report) {
    out.service = report.service ?? null;
  }

  return out;
}
