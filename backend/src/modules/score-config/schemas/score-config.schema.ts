import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

export enum ScoreConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Schema({ _id: false })
export class WinStreakTier {
  @Prop({ type: Number, required: true, min: 1 })
  minWins: number;

  @Prop({ type: Number, required: true, min: 0 })
  exp: number;
}

export const WinStreakTierSchema = SchemaFactory.createForClass(WinStreakTier);

@Schema({ _id: false })
export class ScoreInputCaps {
  @Prop({ type: Number, required: true, min: 0 })
  maxDriftScore: number;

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

  @Prop({ type: Number, required: true, default: 1 })
  version: number;

  @Prop({
    type: String,
    enum: ScoreConfigStatus,
    required: true,
    default: ScoreConfigStatus.INACTIVE,
  })
  status: ScoreConfigStatus;

  @Prop({ type: Number, required: true, default: 500 })
  driftPointsPerExp: number;

  @Prop({ type: Number, required: true, default: 1 })
  driftPointExpPerUnit: number;

  @Prop({ type: Number, required: true, default: 1 })
  longestDriftBaseSeconds: number;

  @Prop({ type: Number, required: true, default: 0.5 })
  longestDriftExpPerSecond: number;

  @Prop({ type: Number, required: true, default: 60 })
  speedBaseSpeed: number;

  @Prop({ type: Number, required: true, default: 2 })
  speedBaseXp: number;

  @Prop({ type: Number, required: true, default: 3 })
  speedExponent: number;

  @Prop({ type: Number, required: true, default: 200 })
  speedCapSpeed: number;

  @Prop({ type: Number, required: true, default: 74 })
  speedCapXp: number;

  @Prop({ type: Number, required: true, default: 30 })
  matchWinExp: number;

  @Prop({ type: Number, required: true, default: 10 })
  matchLossExp: number;

  @Prop({ type: Number, required: true, default: 15 })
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

  @Prop({ type: Number, required: true, default: 15 })
  firstMatchOfDayExp: number;

  @Prop({ type: Number, required: true, default: 1 })
  playTimeBaseSeconds: number;

  @Prop({ type: Number, required: true, default: 0.06 })
  playTimeExpPerSecond: number;

  @Prop({ type: Number, required: true, default: 0.1 })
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

  @Prop({
    type: ScoreInputCapsSchema,
    required: true,
    default: () => ({
      maxDriftScore: 500000,
      maxPeakSpeed: 400,
      maxLongestDriftSec: 600,
      maxPlayTimeSec: 900,
    }),
  })
  inputCaps: ScoreInputCaps;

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
