import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum AuthType {
  GOOGLE = 0,
  /** Retired (no Facebook login). Kept so existing rows still validate; never issue new ones. */
  FACEBOOK = 1,
  APPLE = 2,
  GUEST = 3,
  /**
   * Retired (no email sign-in; email is never stored, Authentication #16).
   * Kept so the enum value stays reserved; never issue new ones. Old rows are
   * removed by migration 20261103091000-mf10NoStoredEmail.
   */
  EMAIL = 4,
}

export enum AuthProviderStatus {
  ACTIVE = 0,
  DISABLED = 1,
  /** Soft-deleted / unlinked row (value 2 kept for existing docs). */
  DELETE = 2,
}

@Schema({
  collection: 'userAuthProviders',
  timestamps: true,
})
export class UserAuthProvider {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  @Prop({ type: Number, enum: AuthType, required: true })
  authType: AuthType;

  @Prop({ type: String, required: true, trim: true })
  authId: string;

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  metaData: Record<string, any>;

  @Prop({ type: Date, default: () => new Date() })
  linkedAt: Date;

  @Prop({
    type: Number,
    enum: AuthProviderStatus,
    default: AuthProviderStatus.ACTIVE,
  })
  status: AuthProviderStatus;
}

export type UserAuthProviderDocument = HydratedDocument<UserAuthProvider>;
export const UserAuthProviderSchema =
  SchemaFactory.createForClass(UserAuthProvider);

/** One ACTIVE binding per external id; DISABLED/DELETE rows may reuse the same authId. */
UserAuthProviderSchema.index(
  { authType: 1, authId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: AuthProviderStatus.ACTIVE },
    name: 'auth_provider_active_type_id_unique',
  },
);

UserAuthProviderSchema.index(
  {
    userId: 1,
    authType: 1,
  },
  {
    unique: true,
  },
);
