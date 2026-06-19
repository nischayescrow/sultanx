import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum DoNotFinishReason {
  NONE = 0,
  DISCONNECTED = 1,
  ABORTED = 2,
}

export const MatchDataHistoryGameMode = [
  'Eliminate',
  'DriftDual',
  'FreeToPlay',
];

export enum RoomType {
  ONLINE_ROOM = 0,
  CREATED_ROOM = 1,
  JOINED_ROOM = 2,
  TRAINING = 3,
}

@Schema({
  collection: 'match-player-data',
  timestamps: true,
})
export class MatchPlayerData {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  user_id: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'MatchHistory',
    required: true,
  })
  match_id: Types.ObjectId;

  @Prop({ type: Number, enum: RoomType })
  room_type: RoomType;

  @Prop({ type: Boolean, default: false })
  isPrivateRoom: boolean;

  @Prop({
    type: Boolean,
    required: true,
    default: false,
  })
  is_master: boolean;

  @Prop({
    type: SchemaTypes.ObjectId,
    // ref: 'User',
    default: null,
  })
  car_id: Types.ObjectId;

  @Prop({
    type: Number,
    required: true,
  })
  position: number;

  @Prop({
    type: Boolean,
    required: false,
    default: false,
  })
  stayTop2: boolean;

  @Prop({
    type: Boolean,
    required: false,
    default: false,
  })
  photoSnaps: boolean;

  @Prop({
    type: Number,
    required: false,
    default: 0,
  })
  microChlWon: number;

  @Prop({
    type: Boolean,
    required: true,
    default: false,
  })
  finished: boolean;

  @Prop({
    type: Number,
    required: true,
  })
  finish_time_ms: number;

  @Prop({
    type: Number,
    required: true,
    enum: DoNotFinishReason,
    default: DoNotFinishReason.NONE,
  })
  dnf_reason: number;

  @Prop({ type: Number, required: true, default: 0 })
  xp: number;

  @Prop({ type: Number, required: true, default: 0 })
  coins: number;

  @Prop({ type: Number, required: true, default: 0 })
  drift_score: number;

  @Prop({ type: Number, required: true, default: 0 })
  top_speed: number;

  @Prop({ type: Number, required: true, default: 0 })
  nitro_usage: number;

  @Prop({ type: Number, required: true, default: 0 })
  crashes: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchPlayerDataDocument = HydratedDocument<MatchPlayerData>;

export const MatchPlayerDataSchema =
  SchemaFactory.createForClass(MatchPlayerData);
