import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum FriendReqStatus {
  PENDING = 0,
  ACCEPTED = 1,
  REJECTED = 2,
}

@Schema({
  collection: 'friend-req',
  timestamps: true,
})
export class FriendReq {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  sender_id: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  receiver_id: Types.ObjectId;

  @Prop({
    type: Number,
    enum: FriendReqStatus,
    default: FriendReqStatus.PENDING,
  })
  status: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type FriendReqDocument = HydratedDocument<FriendReq>;

export const FriendReqSchema = SchemaFactory.createForClass(FriendReq);
