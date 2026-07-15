import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum LeaderboardScope {
  GLOBAL = 0,
  MODE = 1,
}

export enum LeaderboardTimeFilters {
  DAILY = 0,
  WEEKLY = 1,
  MONTHLY = 2,
}

export enum LeaderboardPeriod {
  ALL_TIME = 0,
  DAILY = 1,
  WEEKLY = 2,
  MONTHLY = 3,
}

export enum ResetBoardPeriod {
  DAILY = 0,
  WEEKLY = 1,
  MONTHLY = 2,
}

@Schema({
  collection: 'leaderboard',
  timestamps: true,
})
export class Leaderboard {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
  })
  userId: Types.ObjectId;

  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    default: null,
  })
  gameMode: Types.ObjectId | null;

  @Prop({
    type: Number,
    enum: LeaderboardPeriod,
    required: true,
  })
  period: number;

  @Prop({ type: Number, default: 0 })
  totalDriftScore: number;

  @Prop({ type: Number, default: 0 })
  totalXp: number;

  @Prop({ type: Number, default: 0 })
  matchesPlayed: number;

  @Prop({ type: Number, default: 0 })
  wins: number;

  @Prop({ type: Number, default: 0 })
  leaderboardScore: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type LeaderboardDocument = HydratedDocument<Leaderboard>;

export const LeaderboardSchema = SchemaFactory.createForClass(Leaderboard);

LeaderboardSchema.index(
  { gameMode: 1, period: 1, userId: 1 },
  { unique: true, name: 'gameMode_1_period_1_userId_1' },
);
LeaderboardSchema.index(
  { gameMode: 1, period: 1, totalDriftScore: -1 },
  { name: 'gameMode_1_period_1_totalDriftScore_-1' },
);
