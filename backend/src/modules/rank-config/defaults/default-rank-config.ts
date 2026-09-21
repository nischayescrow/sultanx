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
} from '../schemas/rank-config.schema';

const eliteSingleDriftTiers = [
  { minScore: 8000, xp: 8 },
  { minScore: 5000, xp: 5 },
  { minScore: 2500, xp: 2 },
];

const speedBonusTiers = [
  { minKmh: 160, xp: 5 },
  { minKmh: 130, xp: 3 },
  { minKmh: 100, xp: 1 },
];

export const DEFAULT_RANK_LADDER: RankLadderTierConfig[] = [
  { rank: PlayerRankNo.SALIK, subTierCount: 0, xpPerSubTier: 300 },
  { rank: PlayerRankNo.SAQR, subTierCount: 3, xpPerSubTier: 200 },
  { rank: PlayerRankNo.FURSAN, subTierCount: 3, xpPerSubTier: 300 },
  { rank: PlayerRankNo.AMEER, subTierCount: 3, xpPerSubTier: 400 },
  { rank: PlayerRankNo.MALIK, subTierCount: 3, xpPerSubTier: 500 },
  { rank: PlayerRankNo.SULTAN_X, subTierCount: 0, xpPerSubTier: 2000 },
];

export const DEFAULT_RANK_DEMOTION: RankDemotionConfig = {
  softLandingPercent: 0.75,
  salikLandingXp: 250,
  shieldMatches: 1,
};

export const DEFAULT_RANK_DECAY: RankDecayConfig = {
  graceDays: 7,
  xpPerDay: 20,
  floorXp: 0,
  appliesToRank: PlayerRankNo.SULTAN_X,
};

export const DEFAULT_DRIFT_DUEL_RANK_XP: DriftDuelRankXpConfig = {
  winBaseXp: 25,
  lossBaseXp: -15,
  drawBaseXp: 5,
  winVs2PlusHigherMult: 1.4,
  winVs1HigherMult: 1.2,
  sameRankMult: 1.0,
  lossVs1LowerMult: 1.2,
  lossVs2PlusLowerMult: 1.4,
  winVs1LowerMult: 0.85,
  winVs2PlusLowerMult: 0.7,
  dpDominanceMinRatio: 1.3,
  dpDominanceXp: 8,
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

export const DEFAULT_ELIMINATION_RANK_XP: EliminationRankXpConfig = {
  placementXp: [
    { place: 1, xp: 30 },
    { place: 2, xp: 20 },
    { place: 3, xp: 12 },
    { place: 4, xp: 4 },
    { place: 5, xp: 0 },
    { place: 6, xp: -8 },
  ],
  lastPlaceXp: -15,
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
  };
}
