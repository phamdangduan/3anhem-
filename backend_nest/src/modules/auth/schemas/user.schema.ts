import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { UserRole } from '../../../common/decorators/roles.decorator';

export type UserStatus = 'active' | 'banned' | 'pending';
export type UserDocument = HydratedDocument<User>;

@Schema({
  collection: 'users',
  versionKey: false,
  timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
})
export class User {
  @Prop({ type: String, required: true, unique: true })
  id!: string;

  // Nullable in PG (e.g. seeded provider accounts before first Firebase login)
  @Prop({ type: String, default: null })
  firebase_uid!: string | null;

  @Prop({ type: String, required: true, unique: true })
  email!: string;

  @Prop({ type: String, required: true })
  display_name!: string;

  @Prop({ type: String, default: null })
  avatar_url!: string | null;

  @Prop({ type: String, enum: ['tourist', 'provider', 'admin'], default: 'tourist', required: true })
  role!: UserRole;

  @Prop({ type: String, enum: ['active', 'banned', 'pending'], default: 'active', required: true })
  status!: UserStatus;

  @Prop({ type: Boolean, default: false, required: true })
  social_active!: boolean;

  @Prop({ type: String, default: null })
  phone!: string | null;

  @Prop({ type: Date, default: null })
  last_promo_sent_at!: Date | null;

  created_at?: Date;
  updated_at?: Date;
}

export const UserSchema = SchemaFactory.createForClass(User);

UserSchema.index(
  { firebase_uid: 1 },
  { unique: true, partialFilterExpression: { firebase_uid: { $type: 'string' } } },
);
UserSchema.index({ role: 1, status: 1 });

export function serializeUser(user: Partial<User>): Record<string, any> {
  return {
    id: user.id,
    firebase_uid: user.firebase_uid,
    email: user.email,
    display_name: user.display_name,
    avatar_url: user.avatar_url ?? null,
    photoURL: user.avatar_url ?? null,
    role: user.role ?? 'tourist',
    status: user.status ?? 'active',
    social_active: Boolean(user.social_active),
    phone: user.phone ?? null,
    last_promo_sent_at: user.last_promo_sent_at ?? null,
    created_at: user.created_at ?? null,
    updated_at: user.updated_at ?? null,
  };
}
