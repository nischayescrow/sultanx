import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  LAUNCH_SUB_TIER_SIZE,
  mround5,
  softResetXp,
} from '../config/keys/rank.schema';
import type { RankConfig, RankName } from '../config/keys/rank.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';

/**
 * Season soft reset (Rank Algorithm, GDD 2026-11-26):
 * - #16: at season end, 00:00 Asia/Riyadh on the 1st; a match running at the
 *   reset counts for the season it started in; PRG-04 shows once per Captain
 *   per season at the first login after the reset.
 * - #21 / #22: rank at season end → start sub-tier and RXP, from the `rank`
 *   config key `soft_reset` (defaults = the Season Reset sheet: 750 / 565 /
 *   375 / 250 / 125 / 0, RXP = MROUND(sub-tier size × carry %, 5)). The floor
 *   for the new season is the start rank. BF34b NEW-10: the key stores only
 *   the carry %; the RXP is calculated here from the GDD sub-tier size of the
 *   start rank (RA Formulas #16, `LAUNCH_SUB_TIER_SIZE`), so the values stay
 *   exactly 750 / 565 / 375 / 250 / 125 / 0 whatever ladder a database holds.
 * - #27 / #19: no placement matches and no decay. A new Captain starts in
 *   Salik at 0 RXP; each season starts from the soft-reset position.
 */

export const RANK_NO_BY_NAME: Readonly<Record<RankName, PlayerRankNo>> = {
  salik: PlayerRankNo.SALIK,
  saqr: PlayerRankNo.SAQR,
  fursan: PlayerRankNo.FURSAN,
  ameer: PlayerRankNo.AMEER,
  malik: PlayerRankNo.MALIK,
  sultan_x: PlayerRankNo.SULTAN_X,
};

export const RANK_NAME_BY_NO: Readonly<Record<PlayerRankNo, RankName>> = {
  [PlayerRankNo.SALIK]: 'salik',
  [PlayerRankNo.SAQR]: 'saqr',
  [PlayerRankNo.FURSAN]: 'fursan',
  [PlayerRankNo.AMEER]: 'ameer',
  [PlayerRankNo.MALIK]: 'malik',
  [PlayerRankNo.SULTAN_X]: 'sultan_x',
};

export { mround5 };

/** Sub-tier size (RXP) per rank (default: the GDD launch ladder). */
export type SubTierSizes = Readonly<Record<RankName, number>>;

/** Sizes from a rank-config ladder; ranks it lacks keep the launch size. */
export function subTierSizesOf(
  ladder: ReadonlyArray<{ rank: PlayerRankNo; xpPerSubTier: number }>,
): SubTierSizes {
  const sizes: Record<RankName, number> = { ...LAUNCH_SUB_TIER_SIZE };
  for (const tier of ladder) {
    const name = RANK_NAME_BY_NO[tier.rank];
    if (name) sizes[name] = tier.xpPerSubTier;
  }
  return sizes;
}

/** RXP per peak rank for a soft-reset table (ADM-43 read-only column). */
export function softResetXpTable(
  table: RankConfig['soft_reset'],
  sizes: SubTierSizes = LAUNCH_SUB_TIER_SIZE,
): Record<RankName, number> {
  return Object.fromEntries(
    Object.entries(table).map(([peak, row]) => [
      peak,
      softResetXp(row.carry_pct, sizes[row.rank]),
    ]),
  ) as Record<RankName, number>;
}

/** Where a Captain starts the new season. */
export type SoftResetLanding = {
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
};

/** RA #21 / #22: the start position for a rank at season end. */
export function softResetLanding(
  endRank: PlayerRankNo,
  table: RankConfig['soft_reset'],
  sizes: SubTierSizes = LAUNCH_SUB_TIER_SIZE,
): SoftResetLanding {
  const target = table[RANK_NAME_BY_NO[endRank] ?? 'salik'];
  return {
    rank: RANK_NO_BY_NAME[target.rank],
    subTier: (target.sub_tier ?? RankSubTier.NONE) as RankSubTier,
    rankXp: softResetXp(target.carry_pct, sizes[target.rank]),
  };
}

/** PRG-04 data stored on the new season's row; `shownAt` set by the ack. */
export type SeasonEndReveal = {
  /** The season that ended (the reveal's "Season N ended"). */
  fromSeasonId: number;
  /** Rank at the end of that season (= highest full rank, RA #11). */
  endRank: PlayerRankNo;
  shownAt: Date | null;
};

export type CarriedSeasonState = SoftResetLanding & {
  peakRankThisSeason: PlayerRankNo;
  demotionShieldActive: false;
  duelWinStreak: 0;
  lastRankedMatchAt: null;
  lastDecayAt: null;
  placementRemaining: 0;
  seasonEndReveal: SeasonEndReveal;
};

/**
 * The new season's row from the Captain's latest earlier row. Each season
 * boundary in between applies the reset once more (a Captain who skipped a
 * whole season resets from that season's start rank).
 */
export function carrySeasonState(
  prev: {
    seasonId: number;
    peakRankThisSeason?: PlayerRankNo | null;
    rank: PlayerRankNo;
  },
  toSeasonId: number,
  table: RankConfig['soft_reset'],
  sizes: SubTierSizes = LAUNCH_SUB_TIER_SIZE,
): CarriedSeasonState {
  if (toSeasonId <= prev.seasonId) {
    throw new Error(
      `soft reset goes forward only: season ${prev.seasonId} → ${toSeasonId}`,
    );
  }
  let endRank = prev.peakRankThisSeason ?? prev.rank;
  let landing = softResetLanding(endRank, table, sizes);
  for (let season = prev.seasonId + 1; season < toSeasonId; season += 1) {
    endRank = landing.rank;
    landing = softResetLanding(endRank, table, sizes);
  }
  return {
    ...landing,
    peakRankThisSeason: landing.rank,
    demotionShieldActive: false,
    duelWinStreak: 0,
    lastRankedMatchAt: null,
    lastDecayAt: null,
    placementRemaining: 0,
    seasonEndReveal: { fromSeasonId: toSeasonId - 1, endRank, shownAt: null },
  };
}
