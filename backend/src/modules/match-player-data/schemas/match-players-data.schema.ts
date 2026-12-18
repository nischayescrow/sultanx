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

export enum FindByUserGameMode {
  ELIMINATE = 0,
  DRIFT_DUAL = 1,
  FREE_TO_PLAY = 2,
}

export const UserStateGameModes = ['Eliminate', 'DriftDual'] as const;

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

  /** RankXP earned (or lost) for this match; 0 for non-ranked / unset. */
  @Prop({ type: Number, required: true, default: 0 })
  rankXP: number;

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

  /**
   * BF29: the match ended in a draw (server settle). A draw keeps a win
   * streak (Achievements R7, Player Statistics "Current Win Streak").
   * Rows written before BF29 have no value (read as false).
   */
  @Prop({ type: Boolean, default: false })
  isDraw?: boolean;

  /**
   * BF69 (Anti-Cheat #12): voided after it was paid, or (BF84) before it
   * was paid. The Match History row stays, with 0 points, RXP and RC;
   * Statistics and the boards skip it.
   */
  @Prop({ type: Boolean, default: undefined })
  voided?: boolean;

  @Prop({ type: Boolean, required: true, default: false, index: true })
  settled: boolean;

  @Prop({ type: Date, default: null })
  settledAt?: Date | null;

  /**
   * FreeToPlay (and similar) allow multiple rows per user+match across rejoin sessions.
   * Competitive modes keep multiAttempt=false so the unique partial index applies.
   */
  @Prop({ type: Boolean, required: true, default: false })
  multiAttempt: boolean;

  createdAt?: Date;
  updatedAt?: Date;
}

export type MatchPlayerDataDocument = HydratedDocument<MatchPlayerData>;

export const MatchPlayerDataSchema =
  SchemaFactory.createForClass(MatchPlayerData);

/**
 * One row per user per match for competitive modes only.
 * FreeToPlay rows set multiAttempt=true and are excluded from this index.
 */
MatchPlayerDataSchema.index(
  { userId: 1, matchId: 1 },
  {
    unique: true,
    partialFilterExpression: { multiAttempt: false },
    name: 'match_player_user_match_unique_competitive',
  },
);

/** Latest-row lookups (incl. FreeToPlay multi-attempt under same matchId). */
MatchPlayerDataSchema.index(
  { userId: 1, matchId: 1, createdAt: -1 },
  { name: 'match_player_user_match_createdAt' },
);

/**
 * User history: equality on user + room + settled, then newest first.
 * Replaces the older `{ userId, roomType }` index.
 */
MatchPlayerDataSchema.index(
  { userId: 1, roomType: 1, settled: 1, createdAt: -1 },
  { name: 'match_player_user_room_settled_createdAt' },
);

/** Win-streak and first-of-day queries sort/filter on settledAt. */
MatchPlayerDataSchema.index(
  { userId: 1, settled: 1, settledAt: -1 },
  { name: 'match_player_user_settled_settledAt' },
);
