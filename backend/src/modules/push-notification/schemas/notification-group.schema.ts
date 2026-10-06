import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'notification-groups',
  timestamps: true,
})
export class NotificationGroup {
  @Prop({ type: String, required: true, trim: true, maxlength: 64 })
  name: string;

  @Prop({ type: String, required: true, trim: true })
  nameLower: string;

  @Prop({ type: String, default: null, maxlength: 280 })
  note: string | null;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  createdBy: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationGroupDocument = HydratedDocument<NotificationGroup>;
export const NotificationGroupSchema =
  SchemaFactory.createForClass(NotificationGroup);

NotificationGroupSchema.index({ nameLower: 1 }, { unique: true });
