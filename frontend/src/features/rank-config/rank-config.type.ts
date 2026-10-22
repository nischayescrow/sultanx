export type RankConfigStatus = "active" | "inactive";

export const PlayerRankNo = {
  SULTAN_X: 1,
  MALIK: 2,
  AMEER: 3,
  FURSAN: 4,
  SAQR: 5,
  SALIK: 6,
} as const;

export type PlayerRankNoValue =
  (typeof PlayerRankNo)[keyof typeof PlayerRankNo];

export const PLAYER_RANK_OPTIONS: {
  value: PlayerRankNoValue;
  label: string;
}[] = [
  { value: PlayerRankNo.SALIK, label: "Salik (6)" },
  { value: PlayerRankNo.SAQR, label: "Saqr (5)" },
  { value: PlayerRankNo.FURSAN, label: "Fursan (4)" },
  { value: PlayerRankNo.AMEER, label: "Ameer (3)" },
  { value: PlayerRankNo.MALIK, label: "Malik (2)" },
  { value: PlayerRankNo.SULTAN_X, label: "Sultan X (1)" },
];

export type RankConfigDeleteCheck = {
  canDelete: boolean;
  version: number;
  status: RankConfigStatus;
};

export type RankLadderTier = {
  rank: PlayerRankNoValue;
  subTierCount: number;
  xpPerSubTier: number;
};

export type RankDemotion = {
  softLandingPercent: number;
  salikLandingXp: number;
  shieldMatches: number;
};

export type RankDecay = {
  graceDays: number;
  xpPerDay: number;
  floorXp: number;
  appliesToRank: PlayerRankNoValue;
};

export type RankWinStreakTier = {
  minWins: number;
  xp: number;
};

export type RankEliteDriftTier = {
  minScore: number;
  xp: number;
};

export type RankSpeedBonusTier = {
  minKmh: number;
  xp: number;
};

export type DriftDuelRankXp = {
  winBaseXp: number;
  lossBaseXp: number;
  drawBaseXp: number;
  winVs2PlusHigherMult: number;
  winVs1HigherMult: number;
  sameRankMult: number;
  lossVs1LowerMult: number;
  lossVs2PlusLowerMult: number;
  lossVs1HigherMult?: number;
  lossVs2PlusHigherMult?: number;
  winVs1LowerMult: number;
  winVs2PlusLowerMult: number;
  dpDominanceMinRatio: number;
  dpDominanceXp: number;
  dpEdgeMinRatio: number;
  dpEdgeXp: number;
  dpMatchedMinRatio: number;
  dpMatchedXp: number;
  dpBehindMinRatio: number;
  dpBehindXp: number;
  dpDominatedXp: number;
  eliteSingleDriftTiers: RankEliteDriftTier[];
  speedBonusTiers: RankSpeedBonusTier[];
  winStreakTiers: RankWinStreakTier[];
  quitPenaltyXp: number;
  disconnectPenaltyXp: number;
  disconnectGraceSeconds: number;
};

export type EliminationPlacementXp = {
  place: number;
  xp: number;
};

export type EliminationRankXp = {
  placementXp: EliminationPlacementXp[];
  lastPlaceXp: number;
  dpTop25Xp: number;
  dpTop50Xp: number;
  dpBottom50Xp: number;
  dpBottom25Xp: number;
  eliteSingleDriftTiers: RankEliteDriftTier[];
  speedBonusTiers: RankSpeedBonusTier[];
  final3SurvivalXp: number;
  outlastHigherRankXp: number;
  outlastHigherRankMaxXp: number;
  outlastSameRankXp: number;
  outlastSameRankMaxXp: number;
  quitPreFinal3Xp: number;
  quitPostFinal3Xp: number;
  disconnectPenaltyXp: number;
  disconnectGraceSeconds: number;
};

export type RankInputCaps = {
  maxDriftScore: number;
  maxHighestSingleDriftScore: number;
  maxSpeedKmh: number;
};

export type RankConfigDoc = {
  id: string;
  version: number;
  status: RankConfigStatus;
  ladder: RankLadderTier[];
  demotion: RankDemotion;
  decay: RankDecay;
  driftDuel: DriftDuelRankXp;
  elimination: EliminationRankXp;
  inputCaps: RankInputCaps;
  lowRankCushion?: { ranks: PlayerRankNoValue[]; duelLossBaseXp: number };
  createdAt?: string;
  updatedAt?: string;
};
