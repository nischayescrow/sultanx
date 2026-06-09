import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { Document, HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum MatchStatus {
  CREATED = 0,
  COMPLETED = 1,
  ABORTED = 2,
}

export enum RoomType {
  ONLINE_ROOM = 0,
  CREATED_ROOM = 1,
  JOINED_ROOM = 2,
}

export enum DoNotFinishReason {
  NONE = 0,
  DISCONNECTED = 1,
  ABORTED = 2,
}

@Schema({
  collection: 'match-history',
  timestamps: true,
})
export class MatchHistory extends Document {
  @Prop({
    type: String,
    required: true,
    unique: true,
  })
  room_id: string;

  @Prop({ type: Number, enum: RoomType, default: RoomType.ONLINE_ROOM })
  room_type: RoomType;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  game_mode: Types.ObjectId;

  @Prop({ type: Number, enum: MatchStatus, default: MatchStatus.CREATED })
  status: MatchStatus;

  @Prop({ type: Date })
  started_at: Date;

  @Prop({ type: Date, default: null, nullable: true })
  ended_at: Date;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchHistoryDocument = HydratedDocument<MatchHistory>;

export const MatchHistorySchema = SchemaFactory.createForClass(MatchHistory);
