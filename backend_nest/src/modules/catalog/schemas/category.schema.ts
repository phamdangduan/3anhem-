import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { resolveMediaUrl, toIsoTimestamp } from '../../../common/utils/string.util';

export type CategoryDocument = HydratedDocument<Category>;

@Schema({
  collection: 'categories',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Category {
  // BSON Int32 auto-increment allocated via CounterService('categories')
  @Prop({ type: Number, required: true, unique: true })
  id!: number;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({ type: String, required: true, unique: true })
  slug!: string;

  @Prop({ type: String, default: 'Tag', required: true })
  icon!: string;

  @Prop({ type: String, default: null })
  icon_url!: string | null;

  @Prop({ type: String, default: null })
  description!: string | null;

  created_at?: Date;
  updated_at?: Date;
}

export const CategorySchema = SchemaFactory.createForClass(Category);

export function serializeCategory(
  category: Partial<Category> & { services?: Record<string, any>[] },
  appUrl = '',
): Record<string, any> {
  const result: Record<string, any> = {
    id: Number(category.id),
    name: category.name,
    slug: category.slug,
    icon: category.icon ?? 'Tag',
    icon_url: resolveMediaUrl(category.icon_url, appUrl),
    description: category.description ?? null,
    created_at: toIsoTimestamp(category.created_at),
  };

  if (Array.isArray(category.services)) {
    result.services = category.services;
  }

  return result;
}
