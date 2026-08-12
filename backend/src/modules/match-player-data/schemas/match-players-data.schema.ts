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

export enum FindByUserGameMode {
  ELIMINATE = 0,
  DRIFT_DUAL = 1,
  FREE_TO_PLAY = 2,
}

export const UserStateGameModes = ['DriftDual', 'Eliminate'] as const;

export enum UserStateGameMode {
  ELIMINATE = 0,
  DRIFT_DUAL = 1,
}

export enum RoomType {
  ONLINE_ROOM = 0,
  CREATED_ROOM = 1,
  JOINED_ROOM = 2,
  TRAINING = 3,
}

export enum FindByUserRoomType {
  ONLINE = 0,
  CUSTOM = 1,
}

export enum UserStateSeasons {
  ALL = 0,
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
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'MatchHistory',
    required: true,
    index: true,
  })
  matchId: Types.ObjectId;

  @Prop({ type: Number, enum: RoomType })
  roomType: RoomType;

  @Prop({ type: Boolean, default: false })
  isPrivateRoom: boolean;

  @Prop({
    type: Boolean,
    required: true,
    default: false,
  })
  isMaster: boolean;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'Car',
    default: null,
  })
  carId: Types.ObjectId;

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
  finishTimeSec: number;

  @Prop({
    type: Number,
    required: true,
    enum: DoNotFinishReason,
    default: DoNotFinishReason.NONE,
  })
  dnfReason: number;

  @Prop({ type: Number, required: true, default: 0 })
  xp: number;

  @Prop({ type: Number, required: true, default: 0 })
  coins: number;

  @Prop({ type: Number, required: true, default: 0 })
  driftScore: number;

  @Prop({ type: Number, required: true, default: 0 })
  topSpeed: number;

  /** Active drift time in seconds (excludes idle) — required for mission SR1. */
  @Prop({ type: Number, required: false, default: 0 })
  activeDriftTimeSec: number;

  /** Peak unbroken one-drift chain score — required for mission SR3. */
  @Prop({ type: Number, required: false, default: 0 })
  highestOneDriftScore: number;

  @Prop({ type: Number, required: true, default: 0 })
  nitroUsage: number;

  @Prop({ type: Number, required: true, default: 0 })
  crashes: number;

  /**
   * True once end-of-match stats have been applied (and rewards credited).
   * Further saves for this row are ignored (idempotent settle).
   */
  @Prop({ type: Boolean, required: true, default: false, index: true })
  settled: boolean;

  @Prop({ type: Date, default: null })
  settledAt?: Date | null;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchPlayerDataDocument = HydratedDocument<MatchPlayerData>;

export const MatchPlayerDataSchema =
  SchemaFactory.createForClass(MatchPlayerData);

MatchPlayerDataSchema.index({
  userId: 1,
  matchId: 1,
  settled: 1,
  createdAt: -1,
});
MatchPlayerDataSchema.index({ userId: 1, roomType: 1 });
