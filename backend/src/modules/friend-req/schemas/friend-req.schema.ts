import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/** Minimal schema for admin hard-delete of friend-req collection. */
@Schema({
  collection: 'friend-req',
  timestamps: true,
  strict: false,
})
export class FriendReq {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  senderId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  receiverId: Types.ObjectId;
}

export type FriendReqDocument = HydratedDocument<FriendReq>;
export const FriendReqSchema = SchemaFactory.createForClass(FriendReq);
