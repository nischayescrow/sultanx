import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankConfigConstants } from '../rank-config/types/rank-config.types';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { getLadderTier } from './rank-progression.engine';

/**
 * PDF season system (v1 is temp seasonId=1 — none of this runs yet).
 *
 * After a real season ends:
 * 1. Persist peakRankThisSeason as the season badge (Salik gets none).
 * 2. Create the next-season `player-rank-state` row from {@link mapPeakRankToSoftReset}.
 * 3. Set placementRemaining = {@link DEFAULT_PLACEMENT_MATCH_COUNT} (14-day window).
 * 4. Invalidate `playerRankState:{userId}:*` and sync User.rank to the compressed rank.
 *
 * Placement (when remaining > 0), ranked Duel/Elimination only:
 * - Win RankXP is 2× normal (+50 base); loss is 0 (not −15).
 * - Rank-diff multiplier off; promote + rewards allowed; demote blocked.
 * - Cap ≈ previous peak − 1 full rank.
 * - If 5 matches are not finished in 14 days, the soft-reset landing stays.
 *
 * Battle Pass / multi-season catalog work is still out of scope.
 */
export const DEFAULT_PLACEMENT_MATCH_COUNT = 5;
export const PLACEMENT_WINDOW_DAYS = 14;
export const PLACEMENT_WIN_XP_MULTIPLIER = 2;
export const PLACEMENT_LOSS_XP = 0;

export const PLACEMENT_RULES = {
  matchCount: DEFAULT_PLACEMENT_MATCH_COUNT,
  windowDays: PLACEMENT_WINDOW_DAYS,
  winXpMultiplier: PLACEMENT_WIN_XP_MULTIPLIER,
  lossXp: PLACEMENT_LOSS_XP,
  rankDiffMultiplierOff: true,
  allowPromote: true,
  blockDemote: true,
  capAtPreviousPeakMinusOneFullRank: true,
} as const;

/** Destination after soft-reset; xpPercent is of that rank's xpPerSubTier. */
export type SoftResetLanding = {
  rank: PlayerRankNo;
  subTier: RankSubTier;
  xpPercent: number;
};

/**
 * PDF “Step 1 — Soft reset (from previous peak rank)”.
 * Sultan X → Ameer III @ 75%; Malik → Fursan III @ 75%; Ameer → Saqr III @ 75%;
 * Fursan → Saqr II @ 50%; Saqr → Saqr I @ 25%; Salik → Salik @ 0.
 */
export const SOFT_RESET_BY_PEAK: Record<PlayerRankNo, SoftResetLanding> = {
  [PlayerRankNo.SULTAN_X]: {
    rank: PlayerRankNo.AMEER,
    subTier: RankSubTier.III,
    xpPercent: 0.75,
  },
  [PlayerRankNo.MALIK]: {
    rank: PlayerRankNo.FURSAN,
    subTier: RankSubTier.III,
    xpPercent: 0.75,
  },
  [PlayerRankNo.AMEER]: {
    rank: PlayerRankNo.SAQR,
    subTier: RankSubTier.III,
    xpPercent: 0.75,
  },
  [PlayerRankNo.FURSAN]: {
    rank: PlayerRankNo.SAQR,
    subTier: RankSubTier.II,
    xpPercent: 0.5,
  },
  [PlayerRankNo.SAQR]: {
    rank: PlayerRankNo.SAQR,
    subTier: RankSubTier.I,
    xpPercent: 0.25,
  },
  [PlayerRankNo.SALIK]: {
    rank: PlayerRankNo.SALIK,
    subTier: RankSubTier.NONE,
    xpPercent: 0,
  },
};

export type SoftResetNewSeasonState = {
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  demotionShieldActive: boolean;
  duelWinStreak: number;
  lastRankedMatchAt: null;
  lastDecayAt: null;
  placementRemaining: number;
  peakRankThisSeason: PlayerRankNo;
};

/** True while post-reset placement matches remain (PDF 5-match window). */
export function isPlacementActive(placementRemaining: number): boolean {
  return placementRemaining > 0;
}

/** Decrements placement counter after a ranked match; floors at zero. */
export function nextPlacementRemaining(current: number): number {
  return Math.max(0, current - 1);
}

/**
 * Pure mapping for a new-season row. Does not write Mongo/Redis.
 * Call from {@link SeasonRankResetService.softReset} when multi-season ships.
 */
export function mapPeakRankToSoftReset(
  peakRank: PlayerRankNo,
  config: RankConfigConstants,
): SoftResetNewSeasonState {
  const landing =
    SOFT_RESET_BY_PEAK[peakRank] ?? SOFT_RESET_BY_PEAK[PlayerRankNo.SALIK];
  const xpPerSubTier = getLadderTier(config, landing.rank).xpPerSubTier;
  return {
    rank: landing.rank,
    subTier: landing.subTier,
    rankXp: Math.round(xpPerSubTier * landing.xpPercent),
    demotionShieldActive: false,
    duelWinStreak: 0,
    lastRankedMatchAt: null,
    lastDecayAt: null,
    placementRemaining: DEFAULT_PLACEMENT_MATCH_COUNT,
    peakRankThisSeason: landing.rank,
  };
}
