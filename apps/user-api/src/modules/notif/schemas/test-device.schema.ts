import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Allow-listed test devices (ADM-23b "Device registry (team phones)"): a
 * test account whose registered tokens receive test sends. Test sends skip
 * the guardrails, are logged with `isTest` and stay out of analytics.
 */
@Schema({
  collection: 'notif_test_devices',
  timestamps: false,
  versionKey: false,
})
export class NotifTestDevice {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true })
  label: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', default: null })
  createdBy: Types.ObjectId | null;

  @Prop({ type: Date, required: true })
  createdAt: Date;
}

export type NotifTestDeviceDocument = HydratedDocument<NotifTestDevice>;

export const NotifTestDeviceSchema =
  SchemaFactory.createForClass(NotifTestDevice);

NotifTestDeviceSchema.index(
  { userId: 1 },
  { unique: true, name: 'userId_1_unique' },
);
