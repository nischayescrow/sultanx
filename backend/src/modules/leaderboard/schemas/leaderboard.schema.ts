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

export type LeaderboardScope = 'global' | 'friends';

export type LeaderboardPrevPositionField =
  | 'prevGlobalDailyPosition'
  | 'prevFriendsDailyPosition'
  | 'prevGlobalWeeklyPosition'
  | 'prevFriendsWeeklyPosition'
  | 'prevGlobalSeasonPosition'
  | 'prevFriendsSeasonPosition';

export const LEADERBOARD_PERIOD_SORT_FIELD: Record<
  LeaderboardPeriod,
  LeaderboardSortField
> = {
  [LeaderboardPeriod.TODAY]: 'dailyRankXp',
  [LeaderboardPeriod.WEEKLY]: 'weeklyRankXp',
  [LeaderboardPeriod.SEASON]: 'seasonRankXp',
};

/** 0 means this period has no stored baseline yet. */
export const LEADERBOARD_PREV_POSITION_FIELD: Record<
  LeaderboardPeriod,
  Record<LeaderboardScope, LeaderboardPrevPositionField>
> = {
  [LeaderboardPeriod.TODAY]: {
    global: 'prevGlobalDailyPosition',
    friends: 'prevFriendsDailyPosition',
  },
  [LeaderboardPeriod.WEEKLY]: {
    global: 'prevGlobalWeeklyPosition',
    friends: 'prevFriendsWeeklyPosition',
  },
  [LeaderboardPeriod.SEASON]: {
    global: 'prevGlobalSeasonPosition',
    friends: 'prevFriendsSeasonPosition',
  },
};

/** One position per row in the already-sorted list, including equal Rank XP. */
export function assignSequenceRanks<T>(
  rows: T[],
  startRank = 1,
): Array<T & { rank: number }> {
  return rows.map((row, index) => ({ ...row, rank: startRank + index }));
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
   * The score indexes are partial on this flag so top-100 can sort before joins.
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

  /**
   * BF69 (Anti-Cheat #12): the voided matches taken off these counters,
   * written with them, so a match is never taken off twice. Absent until a
   * void.
   */
  @Prop({ type: [String], default: undefined, select: false })
  voidedMatchIds?: string[];

  createdAt?: Date;
  updatedAt?: Date;
}

export type LeaderboardDocument = HydratedDocument<Leaderboard>;

export const LeaderboardSchema = SchemaFactory.createForClass(Leaderboard);

LeaderboardSchema.index({ userId: 1, gameMode: 1 }, { unique: true });

/** Top-100 sorts these before any user or inventory join. */
LeaderboardSchema.index(
  { gameMode: 1, eligible: 1, dailyRankXp: -1, _id: 1 },
  {
    name: 'leaderboard_mode_eligible_daily',
    partialFilterExpression: { eligible: true },
  },
);
LeaderboardSchema.index(
  { gameMode: 1, eligible: 1, weeklyRankXp: -1, _id: 1 },
  {
    name: 'leaderboard_mode_eligible_weekly',
    partialFilterExpression: { eligible: true },
  },
);
LeaderboardSchema.index(
  { gameMode: 1, eligible: 1, seasonRankXp: -1, _id: 1 },
  {
    name: 'leaderboard_mode_eligible_season',
    partialFilterExpression: { eligible: true },
  },
);
