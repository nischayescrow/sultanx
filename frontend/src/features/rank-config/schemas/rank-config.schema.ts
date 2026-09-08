import * as z from "zod";
import { PlayerRankNo } from "../rank-config.type";

const playerRankEnum = z.union([
  z.literal(PlayerRankNo.SULTAN_X),
  z.literal(PlayerRankNo.MALIK),
  z.literal(PlayerRankNo.AMEER),
  z.literal(PlayerRankNo.FURSAN),
  z.literal(PlayerRankNo.SAQR),
  z.literal(PlayerRankNo.SALIK),
]);

const ladderTierSchema = z.object({
  rank: playerRankEnum,
  subTierCount: z.number().min(0).max(3),
  xpPerSubTier: z.number().min(0),
});

const demotionSchema = z.object({
  softLandingPercent: z.number().min(0).max(1),
  salikLandingXp: z.number().min(0),
  shieldMatches: z.number().min(0),
});

const decaySchema = z.object({
  graceDays: z.number().min(0),
  xpPerDay: z.number().min(0),
  floorXp: z.number().min(0),
  appliesToRank: playerRankEnum,
});

const winStreakTierSchema = z.object({
  minWins: z.number().min(1),
  xp: z.number(),
});

const eliteDriftTierSchema = z.object({
  minScore: z.number().min(0),
  xp: z.number(),
});

const speedBonusTierSchema = z.object({
  minKmh: z.number().min(0),
  xp: z.number(),
});

const driftDuelSchema = z.object({
  winBaseXp: z.number(),
  lossBaseXp: z.number(),
  drawBaseXp: z.number(),
  winVs2PlusHigherMult: z.number(),
  winVs1HigherMult: z.number(),
  sameRankMult: z.number(),
  lossVs1LowerMult: z.number(),
  lossVs2PlusLowerMult: z.number(),
  winVs1LowerMult: z.number(),
  winVs2PlusLowerMult: z.number(),
  dpDominanceMinRatio: z.number(),
  dpDominanceXp: z.number(),
  dpEdgeMinRatio: z.number(),
  dpEdgeXp: z.number(),
  dpMatchedMinRatio: z.number(),
  dpMatchedXp: z.number(),
  dpBehindMinRatio: z.number(),
  dpBehindXp: z.number(),
  dpDominatedXp: z.number(),
  eliteSingleDriftTiers: z.array(eliteDriftTierSchema).min(1),
  speedBonusTiers: z.array(speedBonusTierSchema).min(1),
  winStreakTiers: z.array(winStreakTierSchema).min(1),
  quitPenaltyXp: z.number(),
  disconnectPenaltyXp: z.number(),
  disconnectGraceSeconds: z.number().min(0),
});

const eliminationSchema = z.object({
  placementXp: z
    .array(
      z.object({
        place: z.number().min(1),
        xp: z.number(),
      }),
    )
    .min(1),
  lastPlaceXp: z.number(),
  dpTop25Xp: z.number(),
  dpTop50Xp: z.number(),
  dpBottom50Xp: z.number(),
  dpBottom25Xp: z.number(),
  eliteSingleDriftTiers: z.array(eliteDriftTierSchema).min(1),
  speedBonusTiers: z.array(speedBonusTierSchema).min(1),
  final3SurvivalXp: z.number(),
  outlastHigherRankXp: z.number(),
  outlastHigherRankMaxXp: z.number(),
  outlastSameRankXp: z.number(),
  outlastSameRankMaxXp: z.number(),
  quitPreFinal3Xp: z.number(),
  quitPostFinal3Xp: z.number(),
  disconnectPenaltyXp: z.number(),
  disconnectGraceSeconds: z.number().min(0),
});

const inputCapsSchema = z.object({
  maxDriftScore: z.number().min(0),
  maxHighestSingleDriftScore: z.number().min(0),
  maxSpeedKmh: z.number().min(0),
});

export const RankConfigFormSchema = z.object({
  version: z.number({ error: "Version is required" }).min(1),
  status: z.enum(["active", "inactive"]),
  ladder: z.array(ladderTierSchema).min(1),
  demotion: demotionSchema,
  decay: decaySchema,
  driftDuel: driftDuelSchema,
  elimination: eliminationSchema,
  inputCaps: inputCapsSchema,
});

export type RankConfigFormType = z.infer<typeof RankConfigFormSchema>;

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

/** Matches backend default-rank-config payload. */
export const rankConfigDefaultValues: RankConfigFormType = {
  version: 1,
  status: "inactive",
  ladder: [
    { rank: PlayerRankNo.SALIK, subTierCount: 0, xpPerSubTier: 300 },
    { rank: PlayerRankNo.SAQR, subTierCount: 3, xpPerSubTier: 200 },
    { rank: PlayerRankNo.FURSAN, subTierCount: 3, xpPerSubTier: 300 },
    { rank: PlayerRankNo.AMEER, subTierCount: 3, xpPerSubTier: 400 },
    { rank: PlayerRankNo.MALIK, subTierCount: 3, xpPerSubTier: 500 },
    { rank: PlayerRankNo.SULTAN_X, subTierCount: 0, xpPerSubTier: 2000 },
  ],
  demotion: {
    softLandingPercent: 0.75,
    salikLandingXp: 250,
    shieldMatches: 1,
  },
  decay: {
    graceDays: 7,
    xpPerDay: 20,
    floorXp: 0,
    appliesToRank: PlayerRankNo.SULTAN_X,
  },
  driftDuel: {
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
  },
  elimination: {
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
  },
  inputCaps: {
    maxDriftScore: 500000,
    maxHighestSingleDriftScore: 50000,
    maxSpeedKmh: 400,
  },
};

export const toRankConfigPayload = (data: RankConfigFormType) => ({
  version: data.version,
  status: data.status,
  ladder: data.ladder,
  demotion: data.demotion,
  decay: data.decay,
  driftDuel: data.driftDuel,
  elimination: data.elimination,
  inputCaps: data.inputCaps,
});

export const getFirstFormErrorMessage = (
  errors: Record<string, unknown>,
): string | null => {
  for (const value of Object.values(errors)) {
    if (!value || typeof value !== "object") continue;
    if ("message" in value && value.message) {
      return String(value.message);
    }
    const nested = getFirstFormErrorMessage(value as Record<string, unknown>);
    if (nested) return nested;
  }
  return null;
};
