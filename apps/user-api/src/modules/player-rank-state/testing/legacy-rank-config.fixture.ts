import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  RankConfig,
  RankConfigStatus,
} from '@/modules/rank-config/schemas/rank-config.schema';
import {
  DEFAULT_DRIFT_DUEL_RANK_XP,
  DEFAULT_ELIMINATION_RANK_XP,
  DEFAULT_RANK_INPUT_CAPS,
} from '@/modules/rank-config/defaults/default-rank-config';

/**
 * TEST-ONLY: the pre-GDD rank config (old "PDF3" ladder with demotion, shield
 * and decay, no low-rank cushion). Since M03 (P1 T20) the engine ignores its
 * demotion and shield fields and follows Rank_Algorithm #17–18; the RankXP
 * calculator specs calibrated to its tables still use it.
 * Production defaults live in rank-config/defaults/default-rank-config.ts.
 */
export function buildLegacyRankConfigPayload(
  version = 1,
): Omit<RankConfig, 'createdAt' | 'updatedAt'> {
  const eliteSingleDriftTiers = [
    { minScore: 8000, xp: 8 },
    { minScore: 5000, xp: 5 },
    { minScore: 2500, xp: 2 },
  ];
  return {
    version,
    status: RankConfigStatus.ACTIVE,
    ladder: [
      { rank: PlayerRankNo.SALIK, subTierCount: 0, xpPerSubTier: 300 },
      { rank: PlayerRankNo.SAQR, subTierCount: 3, xpPerSubTier: 200 },
      { rank: PlayerRankNo.FURSAN, subTierCount: 3, xpPerSubTier: 300 },
      { rank: PlayerRankNo.AMEER, subTierCount: 3, xpPerSubTier: 400 },
      { rank: PlayerRankNo.MALIK, subTierCount: 3, xpPerSubTier: 500 },
      { rank: PlayerRankNo.SULTAN_X, subTierCount: 0, xpPerSubTier: 2000 },
    ],
    demotion: {
      enabled: true,
      softLandingPercent: 0.75,
      salikLandingXp: 250,
      shieldMatches: 1,
    },
    decay: {
      enabled: true,
      graceDays: 7,
      xpPerDay: 20,
      floorXp: 0,
      appliesToRank: PlayerRankNo.SULTAN_X,
    },
    driftDuel: {
      ...DEFAULT_DRIFT_DUEL_RANK_XP,
      lossVs1HigherMult: 1.0,
      lossVs2PlusHigherMult: 1.0,
      dpDominanceXp: 8,
      eliteSingleDriftTiers,
    },
    elimination: {
      ...DEFAULT_ELIMINATION_RANK_XP,
      placementXp: [
        ...DEFAULT_ELIMINATION_RANK_XP.placementXp,
        { place: 6, xp: -8 },
      ],
      lastPlaceXp: -15,
      // Old percentile rule (index < n×0.25 …) as used by the 6-player legacy sims.
      dpPositionXpByRank: [8, 8, 3, 0, 0, -5],
      eliteSingleDriftTiers,
    },
    inputCaps: DEFAULT_RANK_INPUT_CAPS,
    lowRankCushion: { ranks: [], duelLossBaseXp: -8 },
  };
}
