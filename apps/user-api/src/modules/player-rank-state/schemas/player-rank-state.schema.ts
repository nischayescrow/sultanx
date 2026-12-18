import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, SchemaTypes, Types } from 'mongoose';
import type { RankCorrection, RankReversal } from '../rank-reversal';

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

  /** Legacy, always null: RXP never decays (Rank Algorithm #27, BF21). */
  @Prop({ type: Date, default: null })
  lastDecayAt: Date | null;

  /**
   * Legacy field, always 0: the game has no placement matches (Rank
   * Algorithm #27, BF21). Kept so existing rows and clients still read.
   */
  @Prop({ type: Number, required: true, default: 0, min: 0 })
  placementRemaining: number;

  /**
   * Best (highest prestige) rank this season.
   * The season soft reset reads this field; do not reset it mid-season.
   */
  @Prop({
    type: Number,
    enum: PlayerRankNo,
    required: true,
    default: PlayerRankNo.SALIK,
  })
  peakRankThisSeason: PlayerRankNo;

  /**
   * PRG-04 season-end reveal (BF21, Rank Algorithm #16), set on the row the
   * soft reset creates: the season that ended and the rank at its end.
   * `shownAt` is set once the client has shown it (once per season). Null on
   * a Captain's first season.
   */
  @Prop({
    type: {
      _id: false,
      fromSeasonId: { type: Number, required: true },
      endRank: { type: Number, enum: PlayerRankNo, required: true },
      shownAt: { type: Date, default: null },
    },
    default: null,
  })
  seasonEndReveal?: {
    fromSeasonId: number;
    endRank: PlayerRankNo;
    shownAt: Date | null;
  } | null;

  /**
   * M28 R2: the last RANKED_MATCH_IDS_KEPT matches whose RXP this row holds,
   * written in the same update as the RXP, so a settle retry never applies a
   * match twice. Internal: not in the client view. Absent until a match.
   */
  @Prop({ type: [String], default: undefined })
  rankedMatchIds?: string[];

  /**
   * BF69 (Anti-Cheat #12): the voided matches whose RXP was taken back from
   * this row, written in the same update as the new place, so a match is never
   * taken off twice. Internal: not in the client view. Absent until a void.
   */
  @Prop({ type: [SchemaTypes.Mixed], default: undefined })
  rankReversals?: RankReversal[];

  /**
   * BF73 (Rank Algorithm #29): the matches whose result a late void corrected
   * to a win, with the RXP added, written in the same update as the new place.
   * Internal: not in the client view. Absent until a correction.
   */
  @Prop({ type: [SchemaTypes.Mixed], default: undefined })
  rankCorrections?: RankCorrection[];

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
