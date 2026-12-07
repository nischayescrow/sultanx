import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  DriftDuelRankXpConfig,
  EliminationRankXpConfig,
  RankConfig,
  RankConfigStatus,
  RankDecayConfig,
  RankDemotionConfig,
  RankInputCaps,
  RankLadderTierConfig,
  RankLowRankCushion,
} from '../schemas/rank-config.schema';

/** Rank_Algorithm single-drift bonus: ≥2,000 +8 · ≥1,200 +5 · ≥600 +2. */
const eliteSingleDriftTiers = [
  { minScore: 2000, xp: 8 },
  { minScore: 1200, xp: 5 },
  { minScore: 600, xp: 2 },
];

/** Rank_Algorithm top speed while drifting: ≥160 +5 · ≥130 +3 · ≥100 +1. */
const speedBonusTiers = [
  { minKmh: 160, xp: 5 },
  { minKmh: 130, xp: 3 },
  { minKmh: 100, xp: 1 },
];

/**
 * Rank_Algorithm Formulas #16 (GDD 2026-10-21): XP per sub-tier (Salik and
 * Sultan X are single tier). Entries: Saqr I 200 · Fursan I 1,700 ·
 * Ameer I 3,950 · Malik I 6,950 · Sultan X 12,950.
 */
export const DEFAULT_RANK_LADDER: RankLadderTierConfig[] = [
  { rank: PlayerRankNo.SALIK, subTierCount: 0, xpPerSubTier: 200 },
  { rank: PlayerRankNo.SAQR, subTierCount: 3, xpPerSubTier: 500 },
  { rank: PlayerRankNo.FURSAN, subTierCount: 3, xpPerSubTier: 750 },
  { rank: PlayerRankNo.AMEER, subTierCount: 3, xpPerSubTier: 1000 },
  { rank: PlayerRankNo.MALIK, subTierCount: 3, xpPerSubTier: 2000 },
  { rank: PlayerRankNo.SULTAN_X, subTierCount: 0, xpPerSubTier: 5000 },
];

/** Removed by Rank_Algorithm rules 11–14 (season rank floor instead). */
export const DEFAULT_RANK_DEMOTION: RankDemotionConfig = {
  enabled: false,
  softLandingPercent: 0.75,
  salikLandingXp: 250,
  shieldMatches: 1,
};

/**
 * @deprecated Removed by Rank_Algorithm rule 15 / #27; ignored, nothing reads
 * it (BF21, Maulik §95.26). Still written so stored versions keep their shape
 * until a later clean-up migration drops the field.
 */
export const DEFAULT_RANK_DECAY: RankDecayConfig = {
  enabled: false,
  graceDays: 7,
  xpPerDay: 20,
  floorXp: 0,
  appliesToRank: PlayerRankNo.SULTAN_X,
};

/** Rank_Algorithm rule 5. */
export const DEFAULT_LOW_RANK_CUSHION: RankLowRankCushion = {
  ranks: [PlayerRankNo.SALIK, PlayerRankNo.SAQR],
  duelLossBaseXp: -8,
};

/** Rank_Algorithm Drift Duel RankXP table. */
export const DEFAULT_DRIFT_DUEL_RANK_XP: DriftDuelRankXpConfig = {
  winBaseXp: 25,
  lossBaseXp: -15,
  drawBaseXp: 5,
  winVs2PlusHigherMult: 1.4,
  winVs1HigherMult: 1.2,
  sameRankMult: 1.0,
  lossVs1LowerMult: 1.2,
  lossVs2PlusLowerMult: 1.4,
  // Rank_Algorithm #3/#24: a loss to any higher full rank is ×0.8 (G-02).
  lossVs1HigherMult: 0.8,
  lossVs2PlusHigherMult: 0.8,
  winVs1LowerMult: 0.85,
  winVs2PlusLowerMult: 0.7,
  dpDominanceMinRatio: 1.3,
  dpDominanceXp: 10,
  dpEdgeMinRatio: 1.1,
  dpEdgeXp: 6,
  dpMatchedMinRatio: 0.9,
  dpMatchedXp: 0,
  dpBehindMinRatio: 0.7,
  dpBehindXp: -4,
  dpDominatedXp: -8,
  eliteSingleDriftTiers,
  speedBonusTiers,
  winStreakTiers: [
    { minWins: 2, xp: 5 },
    { minWins: 3, xp: 10 },
    { minWins: 4, xp: 15 },
    { minWins: 5, xp: 20 },
  ],
  quitPenaltyXp: -30,
  disconnectPenaltyXp: -20,
  disconnectGraceSeconds: 90,
};

/** Rank_Algorithm Elimination RankXP table (5 players). */
export const DEFAULT_ELIMINATION_RANK_XP: EliminationRankXpConfig = {
  placementXp: [
    { place: 1, xp: 30 },
    { place: 2, xp: 20 },
    { place: 3, xp: 12 },
    { place: 4, xp: 4 },
    { place: 5, xp: 0 },
  ],
  lastPlaceXp: 0,
  dpTop25Xp: 8,
  dpTop50Xp: 3,
  dpBottom50Xp: 0,
  dpBottom25Xp: -5,
  eliteSingleDriftTiers,
  speedBonusTiers,
  final3SurvivalXp: 5,
  outlastHigherRankXp: 5,
  outlastHigherRankMaxXp: 15,
  outlastSameRankXp: 2,
  outlastSameRankMaxXp: 10,
  quitPreFinal3Xp: -30,
  quitPostFinal3Xp: -15,
  disconnectPenaltyXp: -20,
  disconnectGraceSeconds: 90,
};

export const DEFAULT_RANK_INPUT_CAPS: RankInputCaps = {
  maxDriftScore: 500000,
  maxHighestSingleDriftScore: 50000,
  maxSpeedKmh: 400,
};

/** Pure helper assembling input for downstream services. */
export function buildDefaultRankConfigPayload(
  version = 1,
): Omit<RankConfig, 'createdAt' | 'updatedAt'> {
  return {
    version,
    status: RankConfigStatus.ACTIVE,
    ladder: DEFAULT_RANK_LADDER,
    demotion: DEFAULT_RANK_DEMOTION,
    decay: DEFAULT_RANK_DECAY,
    driftDuel: DEFAULT_DRIFT_DUEL_RANK_XP,
    elimination: DEFAULT_ELIMINATION_RANK_XP,
    inputCaps: DEFAULT_RANK_INPUT_CAPS,
    lowRankCushion: DEFAULT_LOW_RANK_CUSHION,
  };
}
