import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * REJECTED (M10): the receiver rejected it. Reject is silent (Friend System
 * R6), so the sender keeps seeing it as Pending until it expires.
 */
export enum FriendReqStatus {
  PENDING = 0,
  ACCEPTED = 1,
  REJECTED = 2,
}

/** Unanswered requests expire after 30 days (Friend System R8). */
export const FRIEND_REQUEST_TTL_DAYS = 30;

@Schema({
  collection: 'friend-req',
  timestamps: true,
})
export class FriendReq {
  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  senderId: Types.ObjectId;

  @Prop({ type: SchemaTypes.ObjectId, ref: 'User', required: true })
  receiverId: Types.ObjectId;

  @Prop({
    type: Number,
    enum: FriendReqStatus,
    default: FriendReqStatus.PENDING,
  })
  status: number;

  /**
   * Pending and rejected requests: createdAt + 30 days, removed by the TTL
   * index. Unset on accept, so friendships never expire.
   */
  @Prop({ type: Date, required: false })
  expiresAt?: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type FriendReqDocument = HydratedDocument<FriendReq>;

export const FriendReqSchema = SchemaFactory.createForClass(FriendReq);

FriendReqSchema.index(
  { senderId: 1, receiverId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: FriendReqStatus.PENDING },
    name: 'friend_req_pending_sender_receiver_unique',
  },
);

/** R8 expiry: Mongo deletes the row once `expiresAt` passes (M10 migration). */
FriendReqSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0, name: 'friend_req_expires_ttl' },
);

/** Pending-cap counts and the Requests tab (M10). */
FriendReqSchema.index(
  { receiverId: 1, status: 1 },
  { name: 'friend_req_receiver_status' },
);
FriendReqSchema.index(
  { senderId: 1, status: 1 },
  { name: 'friend_req_sender_status' },
);
