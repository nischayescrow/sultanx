import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum DoNotFinishReason {
  NONE = 0, // finished match
  DISCONNECTED = 1,
  QUIT = 2,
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
    type: [
      {
        challenge_code: { type: String, required: true },
        challenge_position: { type: Number, required: true, min: 1 },
      },
    ],
    required: false,
    default: [],
  })
  microChlWon: Array<{
    challenge_code: string;
    challenge_position: number;
  }>;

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

  @Prop({ type: Number, required: true, default: 0 })
  longestDriftTime: number;

  /** Highest single-drift point score in the match (RankXP elite tiers). */
  @Prop({ type: Number, required: true, default: 0 })
  highestSingleDriftScore: number;

  @Prop({ type: Boolean, required: true, default: false })
  reachedFinal3: boolean;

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
