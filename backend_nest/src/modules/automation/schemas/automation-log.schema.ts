import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes } from 'mongoose';
import { toIsoTimestamp } from '../../../common/utils/string.util';

export type AutomationLogDocument = HydratedDocument<AutomationLog>;

@Schema({
  collection: 'automation_logs',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class AutomationLog {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  @Prop({ type: String, default: null })
  user_id!: string | null;

  @Prop({ type: String, required: true })
  email!: string;

  @Prop({ type: String, required: true })
  display_name!: string;

  @Prop({ type: String, required: true })
  campaign_type!: string;

  @Prop({ type: String, default: null })
  service_name!: string | null;

  @Prop({ type: String, default: 'success', required: true })
  status!: string;

  @Prop({ type: SchemaTypes.Mixed, default: null })
  metadata!: Record<string, any> | any[] | null;

  created_at?: Date;
  updated_at?: Date;
}

export const AutomationLogSchema = SchemaFactory.createForClass(AutomationLog);

AutomationLogSchema.index({ created_at: -1 });
AutomationLogSchema.index({ campaign_type: 1, created_at: -1 });
AutomationLogSchema.index({ user_id: 1, created_at: -1 });

export function serializeAutomationLog(doc: Partial<AutomationLog>): Record<string, any> {
  return {
    id: doc.id,
    user_id: doc.user_id ?? null,
    email: doc.email,
    display_name: doc.display_name,
    campaign_type: doc.campaign_type,
    service_name: doc.service_name ?? null,
    status: doc.status ?? 'success',
    metadata: doc.metadata ?? null,
    created_at: toIsoTimestamp(doc.created_at),
    updated_at: toIsoTimestamp(doc.updated_at),
  };
}
