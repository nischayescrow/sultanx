import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum AuthType {
  GOOGLE = 0,
  FACEBOOK = 1,
  APPLE = 2,
  GUEST = 3,
  EMAIL = 4,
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

  @Prop({ type: String, default: null, trim: true })
  email: string | null;

  @Prop({ type: SchemaTypes.Mixed, default: {} })
  metaData: Record<string, any>;

  @Prop({ type: Date, default: () => new Date() })
  linkedAt: Date;
}

export type UserAuthProviderDocument = HydratedDocument<UserAuthProvider>;
export const UserAuthProviderSchema =
  SchemaFactory.createForClass(UserAuthProvider);

UserAuthProviderSchema.index({ authType: 1, authId: 1 }, { unique: true });
UserAuthProviderSchema.index({ userId: 1, authType: 1, authId: 1 });
