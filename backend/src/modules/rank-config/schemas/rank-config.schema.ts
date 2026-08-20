import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export enum RankConfigStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
}

@Schema({ _id: false })
export class RankLadderTierConfig {
  @Prop({ type: Number, enum: PlayerRankNo, required: true })
  rank: PlayerRankNo;

  /** 0 = single tier (Salik / Sultan X); 3 = I/II/III. */
  @Prop({ type: Number, required: true, min: 0, max: 3 })
  subTierCount: number;

  /** XP to clear one sub-tier (or the single Salik / Sultan X bar). */
  @Prop({ type: Number, required: true, min: 0 })
  xpPerSubTier: number;
}

export const RankLadderTierConfigSchema =
  SchemaFactory.createForClass(RankLadderTierConfig);

@Schema({ _id: false })
export class RankDemotionConfig {
  /** Soft landing when demoting to previous rank III (PDF: 75%). */
  @Prop({ type: Number, required: true, default: 0.75, min: 0, max: 1 })
  softLandingPercent: number;

  /** Salik XP after Saqr→Salik demotion (PDF: 250, not 0). */
  @Prop({ type: Number, required: true, default: 250, min: 0 })
  salikLandingXp: number;

  /** Matches of demotion protection after full-rank promote. */
  @Prop({ type: Number, required: true, default: 1, min: 0 })
  shieldMatches: number;
}

export const RankDemotionConfigSchema =
  SchemaFactory.createForClass(RankDemotionConfig);

@Schema({ _id: false })
export class RankDecayConfig {
  @Prop({ type: Number, required: true, default: 7, min: 0 })
  graceDays: number;

  @Prop({ type: Number, required: true, default: 20, min: 0 })
  xpPerDay: number;

  @Prop({ type: Number, required: true, default: 0, min: 0 })
  floorXp: number;

  @Prop({
    type: Number,
    enum: PlayerRankNo,
    required: true,
    default: PlayerRankNo.SULTAN_X,
  })
  appliesToRank: PlayerRankNo;
}

export const RankDecayConfigSchema =
  SchemaFactory.createForClass(RankDecayConfig);

@Schema({ _id: false })
export class RankWinStreakTier {
  @Prop({ type: Number, required: true, min: 1 })
  minWins: number;

  /** Total streak bonus at this tier (not additive on top of lower tiers). */
  @Prop({ type: Number, required: true })
  xp: number;
}

export const RankWinStreakTierSchema =
  SchemaFactory.createForClass(RankWinStreakTier);

@Schema({ _id: false })
export class RankEliteDriftTier {
  @Prop({ type: Number, required: true, min: 0 })
  minScore: number;

  @Prop({ type: Number, required: true })
  xp: number;
}

export const RankEliteDriftTierSchema =
  SchemaFactory.createForClass(RankEliteDriftTier);

@Schema({ _id: false })
export class RankSpeedBonusTier {
  @Prop({ type: Number, required: true, min: 0 })
  minKmh: number;

  @Prop({ type: Number, required: true })
  xp: number;
}

export const RankSpeedBonusTierSchema =
  SchemaFactory.createForClass(RankSpeedBonusTier);

@Schema({ _id: false })
export class DriftDuelRankXpConfig {
  @Prop({ type: Number, required: true, default: 25 })
  winBaseXp: number;

  @Prop({ type: Number, required: true, default: -15 })
  lossBaseXp: number;

  @Prop({ type: Number, required: true, default: 5 })
  drawBaseXp: number;

  @Prop({ type: Number, required: true, default: 1.4 })
  winVs2PlusHigherMult: number;

  @Prop({ type: Number, required: true, default: 1.2 })
  winVs1HigherMult: number;

  @Prop({ type: Number, required: true, default: 1.0 })
  sameRankMult: number;

  @Prop({ type: Number, required: true, default: 1.2 })
  lossVs1LowerMult: number;

  @Prop({ type: Number, required: true, default: 1.4 })
  lossVs2PlusLowerMult: number;

  @Prop({ type: Number, required: true, default: 0.85 })
  winVs1LowerMult: number;

  @Prop({ type: Number, required: true, default: 0.7 })
  winVs2PlusLowerMult: number;

  @Prop({ type: Number, required: true, default: 1.3 })
  dpDominanceMinRatio: number;

  @Prop({ type: Number, required: true, default: 8 })
  dpDominanceXp: number;

  @Prop({ type: Number, required: true, default: 1.1 })
  dpEdgeMinRatio: number;

  @Prop({ type: Number, required: true, default: 5 })
  dpEdgeXp: number;

  @Prop({ type: Number, required: true, default: 0.9 })
  dpMatchedMinRatio: number;

  @Prop({ type: Number, required: true, default: 0 })
  dpMatchedXp: number;

  @Prop({ type: Number, required: true, default: 0.7 })
  dpBehindMinRatio: number;

  @Prop({ type: Number, required: true, default: -4 })
  dpBehindXp: number;

  @Prop({ type: Number, required: true, default: -8 })
  dpDominatedXp: number;

  @Prop({ type: [RankEliteDriftTierSchema], required: true })
  eliteSingleDriftTiers: RankEliteDriftTier[];

  @Prop({ type: [RankSpeedBonusTierSchema], required: true })
  speedBonusTiers: RankSpeedBonusTier[];

  @Prop({ type: [RankWinStreakTierSchema], required: true })
  winStreakTiers: RankWinStreakTier[];

  @Prop({ type: Number, required: true, default: -30 })
  quitPenaltyXp: number;

  @Prop({ type: Number, required: true, default: -20 })
  disconnectPenaltyXp: number;

  @Prop({ type: Number, required: true, default: 90, min: 0 })
  disconnectGraceSeconds: number;
}

export const DriftDuelRankXpConfigSchema =
  SchemaFactory.createForClass(DriftDuelRankXpConfig);

@Schema({ _id: false })
export class EliminationPlacementXp {
  @Prop({ type: Number, required: true, min: 1 })
  place: number;

  @Prop({ type: Number, required: true })
  xp: number;
}

export const EliminationPlacementXpSchema =
  SchemaFactory.createForClass(EliminationPlacementXp);

@Schema({ _id: false })
export class EliminationRankXpConfig {
  @Prop({ type: [EliminationPlacementXpSchema], required: true })
  placementXp: EliminationPlacementXp[];

  /** Last place XP when lobby has 7–8 players (PDF 7th/last). */
  @Prop({ type: Number, required: true, default: -15 })
  lastPlaceXp: number;

  @Prop({ type: Number, required: true, default: 8 })
  dpTop25Xp: number;

  @Prop({ type: Number, required: true, default: 3 })
  dpTop50Xp: number;

  @Prop({ type: Number, required: true, default: 0 })
  dpBottom50Xp: number;

  @Prop({ type: Number, required: true, default: -5 })
  dpBottom25Xp: number;

  @Prop({ type: [RankEliteDriftTierSchema], required: true })
  eliteSingleDriftTiers: RankEliteDriftTier[];

  @Prop({ type: [RankSpeedBonusTierSchema], required: true })
  speedBonusTiers: RankSpeedBonusTier[];

  @Prop({ type: Number, required: true, default: 5 })
  final3SurvivalXp: number;

  @Prop({ type: Number, required: true, default: 5 })
  outlastHigherRankXp: number;

  @Prop({ type: Number, required: true, default: 15 })
  outlastHigherRankMaxXp: number;

  @Prop({ type: Number, required: true, default: 2 })
  outlastSameRankXp: number;

  @Prop({ type: Number, required: true, default: 10 })
  outlastSameRankMaxXp: number;

  @Prop({ type: Number, required: true, default: -30 })
  quitPreFinal3Xp: number;

  @Prop({ type: Number, required: true, default: -15 })
  quitPostFinal3Xp: number;

  @Prop({ type: Number, required: true, default: -20 })
  disconnectPenaltyXp: number;

  @Prop({ type: Number, required: true, default: 90, min: 0 })
  disconnectGraceSeconds: number;
}

export const EliminationRankXpConfigSchema =
  SchemaFactory.createForClass(EliminationRankXpConfig);

@Schema({ _id: false })
export class RankInputCaps {
  @Prop({ type: Number, required: true, default: 500000, min: 0 })
  maxDriftScore: number;

  @Prop({ type: Number, required: true, default: 50000, min: 0 })
  maxHighestSingleDriftScore: number;

  @Prop({ type: Number, required: true, default: 400, min: 0 })
  maxSpeedKmh: number;
}

export const RankInputCapsSchema = SchemaFactory.createForClass(RankInputCaps);

/**
 * Active RankXP rules (PDF ladder + mode formulas).
 * Catalog display/reward stays in `player-rank` module.
 */
@Schema({
  collection: 'rankConfigs',
  timestamps: true,
})
export class RankConfig {
  @Prop({ type: Number, required: true, default: 1 })
  version: number;

  @Prop({
    type: String,
    enum: RankConfigStatus,
    required: true,
    default: RankConfigStatus.INACTIVE,
  })
  status: RankConfigStatus;

  @Prop({ type: [RankLadderTierConfigSchema], required: true })
  ladder: RankLadderTierConfig[];

  @Prop({ type: RankDemotionConfigSchema, required: true })
  demotion: RankDemotionConfig;

  @Prop({ type: RankDecayConfigSchema, required: true })
  decay: RankDecayConfig;

  @Prop({ type: DriftDuelRankXpConfigSchema, required: true })
  driftDuel: DriftDuelRankXpConfig;

  @Prop({ type: EliminationRankXpConfigSchema, required: true })
  elimination: EliminationRankXpConfig;

  @Prop({ type: RankInputCapsSchema, required: true })
  inputCaps: RankInputCaps;

  createdAt?: Date;
  updatedAt?: Date;
}

export type RankConfigDocument = HydratedDocument<RankConfig>;

export const RankConfigSchema = SchemaFactory.createForClass(RankConfig);

RankConfigSchema.index(
  { status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: RankConfigStatus.ACTIVE },
  },
);
