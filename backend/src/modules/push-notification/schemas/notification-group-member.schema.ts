import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

@Schema({
  collection: 'notification-group-members',
  timestamps: true,
})
export class NotificationGroupMember {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'NotificationGroup',
    required: true,
  })
  groupId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  createdAt?: Date;
  updatedAt?: Date;
}

export type NotificationGroupMemberDocument =
  HydratedDocument<NotificationGroupMember>;
export const NotificationGroupMemberSchema = SchemaFactory.createForClass(
  NotificationGroupMember,
);

NotificationGroupMemberSchema.index(
  { groupId: 1, userId: 1 },
  { unique: true },
);
