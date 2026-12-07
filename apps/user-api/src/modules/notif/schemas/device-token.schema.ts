import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { NotifPlatform } from '../types/notif.types';

/**
 * FCM device tokens (Data Model `device_tokens`, Architecture "Token
 * service"): one row per device, several per Captain. A token belongs to one
 * account at a time; it moves on re-login. Deleted on logout, on FCM
 * UNREGISTERED/INVALID and by the 90-day stale sweep.
 */
@Schema({
  collection: 'notif_device_tokens',
  timestamps: false,
  versionKey: false,
})
export class DeviceToken {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  token: string;

  @Prop({ type: String, enum: NotifPlatform, required: true })
  platform: NotifPlatform;

  @Prop({ type: String, default: null })
  appVersion: string | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;

  @Prop({ type: Date, required: true })
  lastSeenAt: Date;
}

export type DeviceTokenDocument = HydratedDocument<DeviceToken>;

export const DeviceTokenSchema = SchemaFactory.createForClass(DeviceToken);

DeviceTokenSchema.index({ token: 1 }, { unique: true, name: 'token_1_unique' });
DeviceTokenSchema.index({ userId: 1 }, { name: 'userId_1' });
DeviceTokenSchema.index({ lastSeenAt: 1 }, { name: 'lastSeenAt_1' });
