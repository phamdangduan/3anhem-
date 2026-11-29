import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type SystemSettingDocument = HydratedDocument<SystemSetting>;

@Schema({
  collection: 'system_settings',
  versionKey: false,
})
export class SystemSetting {
  @Prop({ type: String, required: true, unique: true })
  key!: string;

  @Prop({ type: String, required: true })
  value!: string;

  @Prop({ type: String, default: 'string', required: true })
  type!: string;

  @Prop({ type: String, default: null })
  description!: string | null;

  @Prop({ type: String, default: null })
  updated_by!: string | null;

  @Prop({ type: Date, default: () => new Date(), required: true })
  updated_at!: Date;
}

export const SystemSettingSchema = SchemaFactory.createForClass(SystemSetting);

export function serializeSystemSetting(setting: Partial<SystemSetting>): Record<string, any> {
  return {
    key: setting.key,
    value: setting.value,
    type: setting.type ?? 'string',
    description: setting.description ?? null,
    updated_by: setting.updated_by ?? null,
    updated_at: setting.updated_at ?? null,
  };
}
