import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { resolveMediaUrl } from '../../../common/utils/string.util';

export type LocationDocument = HydratedDocument<Location>;

@Schema({
  collection: 'locations',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class Location {
  // BSON Int32 auto-increment allocated via CounterService('locations')
  @Prop({ type: Number, required: true, unique: true })
  id!: number;

  @Prop({ type: String, required: true })
  name!: string;

  @Prop({ type: String, required: true, unique: true })
  slug!: string;

  @Prop({ type: Number, default: null })
  parent_id!: number | null;

  @Prop({ type: String, default: null })
  image_url!: string | null;

  @Prop({ type: Boolean, default: false, required: true })
  is_popular!: boolean;

  @Prop({ type: String, default: '' })
  description!: string | null;

  @Prop({ type: String, default: 'VN', required: true })
  country_code!: string;

  created_at?: Date;
  updated_at?: Date;
}

export const LocationSchema = SchemaFactory.createForClass(Location);
LocationSchema.index({ parent_id: 1, name: 1 });

export function serializeLocation(
  location: Partial<Location>,
  options: {
    appUrl?: string;
    parent?: Partial<Location> | null;
    includeParent?: boolean;
    children?: Partial<Location>[];
  } = {},
): Record<string, any> {
  const appUrl = options.appUrl ?? '';
  const data: Record<string, any> = {
    id: Number(location.id),
    name: location.name,
    slug: location.slug,
    image_url: resolveMediaUrl(location.image_url, appUrl),
    is_popular: Boolean(location.is_popular),
    description: location.description ?? null,
    country_code: location.country_code ?? 'VN',
    parent_id: location.parent_id !== null && location.parent_id !== undefined
      ? Number(location.parent_id)
      : null,
  };

  if (options.includeParent) {
    data.parent = options.parent ? serializeLocation(options.parent, { appUrl }) : null;
  }

  if (options.children !== undefined) {
    data.children = options.children.map((child) => serializeLocation(child, { appUrl }));
  }

  return data;
}
