import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';

/**
 * Sub-tier within a full rank.
 * 0 = no sub-tiers (Salik / Sultan X). 1|2|3 = I|II|III for Saqr–Malik.
 */
export enum RankSubTier {
  NONE = 0,
  I = 1,
  II = 2,
  III = 3,
}

@Schema({
  collection: 'player-rank-state',
  timestamps: true,
})
export class PlayerRankState {
  @Prop({
    type: SchemaTypes.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  })
  userId: Types.ObjectId;

  /** Active / historical season this ladder row belongs to. */
  @Prop({ type: Number, required: true, index: true })
  seasonId: number;

  @Prop({
    type: Number,
    enum: PlayerRankNo,
    required: true,
    default: PlayerRankNo.SALIK,
  })
  rank: PlayerRankNo;

  @Prop({
    type: Number,
    enum: RankSubTier,
    required: true,
    default: RankSubTier.NONE,
  })
  subTier: RankSubTier;

  /** RankXP inside the current sub-tier / single tier (not User.totalXp). */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  rankXp: number;

  @Prop({ type: Boolean, required: true, default: false })
  demotionShieldActive: boolean;

  /** Consecutive Drift Duel ranked wins; reset on loss/draw/quit. */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  duelWinStreak: number;

  @Prop({ type: Date, default: null })
  lastRankedMatchAt: Date | null;

  /** Last inactivity-decay tick (Sultan X). Cleared on a ranked match. */
  @Prop({ type: Date, default: null })
  lastDecayAt: Date | null;

  /**
   * Ranked placement matches left this season (PDF: 5, 14-day window).
   * Stays 0 until {@link SeasonRankResetService.softReset} is implemented.
   */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  placementRemaining: number;

  /**
   * Best (highest prestige) rank this season.
   * Soft-reset and peak badges both read this field; do not reset it mid-season.
   */
  @Prop({
    type: Number,
    enum: PlayerRankNo,
    required: true,
    default: PlayerRankNo.SALIK,
  })
  peakRankThisSeason: PlayerRankNo;

  createdAt?: Date;
  updatedAt?: Date;
}

export type PlayerRankStateDocument = HydratedDocument<PlayerRankState>;
export const PlayerRankStateSchema =
  SchemaFactory.createForClass(PlayerRankState);

PlayerRankStateSchema.index({ userId: 1, seasonId: 1 }, { unique: true });
PlayerRankStateSchema.index({
  rank: 1,
  seasonId: 1,
  rankXp: 1,
  lastRankedMatchAt: 1,
});
