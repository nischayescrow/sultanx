import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { DEFAULT_SCOREBOARD_LABELS } from '../defaults/default-scoreboard-labels';
import type { RewardRulesV2 } from '../types/reward-rules.types';
import { rewardRulesErrors } from '../reward-rules.validation';

export enum ScoreConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

/** Admin-editable localized titles for the post-match scoreboard UI. */
@Schema({ _id: false })
export class ScoreBoardLabelCopy {
  @Prop({ type: LocalizedText, required: true })
  drift_score: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  longest_drift_sec: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  peak_speed: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  play_time_sec: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  match_result: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  win_streak: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  first_match_of_day: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  challenge_rewards: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  total_xp: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  coins: LocalizedText;

  @Prop({ type: LocalizedText, required: true })
  level_progress: LocalizedText;

  /** Plain title only (e.g. "Level") — client uses scoreBoard.level for the number. */
  @Prop({ type: LocalizedText, required: true })
  level: LocalizedText;

  /** Post-match rewards screen / panel title. */
  @Prop({ type: LocalizedText, required: true })
  reward_title: LocalizedText;
}

export const ScoreBoardLabelCopySchema =
  SchemaFactory.createForClass(ScoreBoardLabelCopy);

@Schema({ _id: false })
export class WinStreakTier {
  @Prop({ type: Number, required: true, min: 1 })
  minWins: number;

  @Prop({ type: Number, required: true, min: 0 })
  exp: number;
}

export const WinStreakTierSchema = SchemaFactory.createForClass(WinStreakTier);

/** Semantic room buckets for drift-score anti-cheat caps. */
@Schema({ _id: false })
export class MaxDriftScoreByRoom {
  /** roomType 0 */
  @Prop({ type: Number, required: true, min: 0, default: 500000 })
  online: number;

  /** roomType 1|2, isPrivateRoom false */
  @Prop({ type: Number, required: true, min: 0, default: 500000 })
  customPublic: number;

  /** roomType 1|2, isPrivateRoom true */
  @Prop({ type: Number, required: true, min: 0, default: 500000 })
  customPrivate: number;

  /** roomType 3 */
  @Prop({ type: Number, required: true, min: 0, default: 500000 })
  training: number;
}

export const MaxDriftScoreByRoomSchema =
  SchemaFactory.createForClass(MaxDriftScoreByRoom);

@Schema({ _id: false })
export class ScoreInputCaps {
  /** Legacy / fallback when maxDriftScoreByRoom key is missing. */
  @Prop({ type: Number, required: true, min: 0 })
  maxDriftScore: number;

  @Prop({
    type: MaxDriftScoreByRoomSchema,
    required: true,
    default: () => ({
      online: 500000,
      customPublic: 500000,
      customPrivate: 500000,
      training: 500000,
    }),
  })
  maxDriftScoreByRoom: MaxDriftScoreByRoom;

  @Prop({ type: Number, required: true, min: 0 })
  maxPeakSpeed: number;

  @Prop({ type: Number, required: true, min: 0 })
  maxLongestDriftSec: number;

  @Prop({ type: Number, required: true, min: 0 })
  maxPlayTimeSec: number;
}

export const ScoreInputCapsSchema =
  SchemaFactory.createForClass(ScoreInputCaps);

@Schema({
  collection: 'scoreConfigs',
  timestamps: true,
})
export class ScoreConfig {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'GameMode',
    required: true,
  })
  gameMode: Types.ObjectId;

  @Prop({ type: Number, required: true, default: 1, min: 0 })
  version: number;

  @Prop({
    type: String,
    enum: ScoreConfigStatus,
    required: true,
    default: ScoreConfigStatus.INACTIVE,
  })
  status: ScoreConfigStatus;

  @Prop({ type: Number, required: true, default: 500, min: 0 })
  driftPointsPerExp: number;

  @Prop({ type: Number, required: true, default: 1, min: 0 })
  driftPointExpPerUnit: number;

  @Prop({ type: Number, required: true, default: 1, min: 0 })
  longestDriftBaseSeconds: number;

  @Prop({ type: Number, required: true, default: 0.5, min: 0 })
  longestDriftExpPerSecond: number;

  @Prop({ type: Number, required: true, default: 60, min: 0 })
  speedBaseSpeed: number;

  @Prop({ type: Number, required: true, default: 2, min: 0 })
  speedBaseXp: number;

  @Prop({ type: Number, required: true, default: 3, min: 0 })
  speedExponent: number;

  @Prop({ type: Number, required: true, default: 200, min: 0 })
  speedCapSpeed: number;

  @Prop({ type: Number, required: true, default: 74, min: 0 })
  speedCapXp: number;

  @Prop({ type: Number, required: true, default: 30, min: 0 })
  matchWinExp: number;

  @Prop({ type: Number, required: true, default: 10, min: 0 })
  matchLossExp: number;

  @Prop({ type: Number, required: true, default: 15, min: 0 })
  matchDrawExp: number;

  @Prop({
    type: [WinStreakTierSchema],
    default: [
      { minWins: 2, exp: 5 },
      { minWins: 3, exp: 10 },
      { minWins: 4, exp: 15 },
      { minWins: 5, exp: 20 },
    ],
  })
  winStreakTiers: WinStreakTier[];

  @Prop({ type: Number, required: true, default: 15, min: 0 })
  firstMatchOfDayExp: number;

  @Prop({ type: Number, required: true, default: 1, min: 0 })
  playTimeBaseSeconds: number;

  @Prop({ type: Number, required: true, default: 0.06, min: 0 })
  playTimeExpPerSecond: number;

  @Prop({ type: Number, required: true, default: 0.1, min: 0 })
  softCurrencyRatio: number;

  @Prop({
    type: [SchemaTypes.ObjectId],
    ref: 'Challenge',
    default: [],
  })
  challenges: Types.ObjectId[];

  @Prop({ type: Boolean, required: true, default: false })
  enablePlayTime: boolean;

  @Prop({ type: Boolean, required: true, default: true })
  enableMatchResult: boolean;

  @Prop({ type: Boolean, required: true, default: true })
  enableWinStreak: boolean;

  @Prop({ type: Boolean, required: true, default: true })
  enableFirstMatchOfDay: boolean;

  /** Reserved for later — calculator ignores challenge XP while false. */
  @Prop({ type: Boolean, required: true, default: false })
  enableChallengeExp: boolean;

  /**
   * FreeToPlay challenge race duration in seconds (global for all challenges).
   * Optional — set by admin when configuring FreeToPlay.
   */
  @Prop({ type: Number, required: false, min: 1, default: undefined })
  duration?: number;

  /**
   * Interval between challenge popups in seconds (global).
   * Optional — set by admin when configuring FreeToPlay.
   */
  @Prop({ type: Number, required: false, min: 1, default: undefined })
  intervalTime?: number;

  /**
   * Countdown before challenge popup appears in seconds (global).
   * Optional — set by admin when configuring FreeToPlay.
   */
  @Prop({ type: Number, required: false, min: 0, default: undefined })
  popUpCountDown?: number;

  @Prop({
    type: ScoreInputCapsSchema,
    required: true,
    default: () => ({
      maxDriftScore: 500000,
      maxDriftScoreByRoom: {
        online: 500000,
        customPublic: 500000,
        customPrivate: 500000,
        training: 500000,
      },
      maxPeakSpeed: 400,
      maxLongestDriftSec: 600,
      maxPlayTimeSec: 900,
    }),
  })
  inputCaps: ScoreInputCaps;

  @Prop({
    type: ScoreBoardLabelCopySchema,
    required: true,
    default: () => ({ ...DEFAULT_SCOREBOARD_LABELS }),
  })
  labels: ScoreBoardLabelCopy;

  /**
   * Reward rules v2: the GDD reward tables as data (P1 T08). Absent on
   * pre-v2 rows, where `DEFAULT_REWARD_RULES` applies. The legacy fields
   * above stay until the client settle path is retired (T30).
   */
  @Prop({
    type: SchemaTypes.Mixed,
    required: false,
    default: undefined,
    validate: {
      validator: (rules: RewardRulesV2 | undefined) =>
        rules === undefined ||
        rules === null ||
        rewardRulesErrors(rules).length === 0,
      message: (props: { value: RewardRulesV2 }) =>
        `Invalid reward rules: ${rewardRulesErrors(props.value).join('; ')}`,
    },
  })
  rules?: RewardRulesV2;

  createdAt?: Date;
  updatedAt?: Date;
}

export type ScoreConfigDocument = HydratedDocument<ScoreConfig>;

export const ScoreConfigSchema = SchemaFactory.createForClass(ScoreConfig);

ScoreConfigSchema.index(
  { gameMode: 1 },
  {
    unique: true,
    partialFilterExpression: { status: ScoreConfigStatus.ACTIVE },
  },
);
