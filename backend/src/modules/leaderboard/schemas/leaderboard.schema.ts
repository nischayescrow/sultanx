import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Query-only period selector for GET /leaderboard/table.
 * Scores live as columns on one doc per (userId, gameMode) — not separate period rows.
 */
export enum LeaderboardPeriod {
  TODAY = 0,
  WEEKLY = 1,
  SEASON = 2,
}

export type LeaderboardSortField =
  'dailyRankXp' | 'weeklyRankXp' | 'seasonRankXp';

export const LEADERBOARD_PERIOD_SORT_FIELD: Record<
  LeaderboardPeriod,
  LeaderboardSortField
> = {
  [LeaderboardPeriod.TODAY]: 'dailyRankXp',
  [LeaderboardPeriod.WEEKLY]: 'weeklyRankXp',
  [LeaderboardPeriod.SEASON]: 'seasonRankXp',
};

@Schema({
  collection: 'leaderboard',
  timestamps: true,
})
export class Leaderboard {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  /** Ranked mode only (DriftDual / Eliminate). */
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  gameMode: Types.ObjectId;

  /** Net RankXP gained/lost today (can be negative). Cron zeros at midnight Asia/Riyadh. */
  @Prop({ type: Number, default: 0 })
  dailyRankXp: number;

  /** Net RankXP gained/lost this week. Cron zeros Monday 00:00 Asia/Riyadh. */
  @Prop({ type: Number, default: 0 })
  weeklyRankXp: number;

  /** Net RankXP gained/lost this season. Cron zeros at season start. */
  @Prop({ type: Number, default: 0 })
  seasonRankXp: number;

  /**
   * Active non-admin players are eligible for the table.
   * DriftGame's top-100 indexes are partial on this flag.
   */
  @Prop({ type: Boolean, required: true, default: true })
  eligible: boolean;

  /** Last global daily position. 0 = unset. Cleared with the daily reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevGlobalDailyPosition: number;

  /** Last friends daily position. 0 = unset. Cleared with the daily reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevFriendsDailyPosition: number;

  /** Last global weekly position. 0 = unset. Cleared with the Monday reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevGlobalWeeklyPosition: number;

  /** Last friends weekly position. 0 = unset. Cleared with the Monday reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevFriendsWeeklyPosition: number;

  /** Last global season position. 0 = unset. Cleared with the season reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevGlobalSeasonPosition: number;

  /** Last friends season position. 0 = unset. Cleared with the season reset. */
  @Prop({ type: Number, required: true, default: 0 })
  prevFriendsSeasonPosition: number;

  createdAt?: Date;
  updatedAt?: Date;
}

export type LeaderboardDocument = HydratedDocument<Leaderboard>;

export const LeaderboardSchema = SchemaFactory.createForClass(Leaderboard);

LeaderboardSchema.index({ userId: 1, gameMode: 1 }, { unique: true });
LeaderboardSchema.index({ gameMode: 1, dailyRankXp: -1, _id: 1 });
LeaderboardSchema.index({ gameMode: 1, weeklyRankXp: -1, _id: 1 });
LeaderboardSchema.index({ gameMode: 1, seasonRankXp: -1, _id: 1 });
