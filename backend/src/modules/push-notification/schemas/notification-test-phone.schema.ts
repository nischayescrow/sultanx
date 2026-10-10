import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'notification-test-phones',
  timestamps: true,
})
export class NotificationTestPhone {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: true, maxlength: 64 })
  label: string;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationTestPhoneDocument = HydratedDocument<NotificationTestPhone>;
export const NotificationTestPhoneSchema =
  SchemaFactory.createForClass(NotificationTestPhone);

NotificationTestPhoneSchema.index({ userId: 1 }, { unique: true });
