import * as z from "zod";

const winStreakTierSchema = z.object({
  minWins: z.number().min(1, "Min wins must be at least 1"),
  exp: z.number().min(0, "Exp must be 0 or greater"),
});

const inputCapsSchema = z.object({
  maxDriftScore: z.number().min(0),
  maxPeakSpeed: z.number().min(0),
  maxLongestDriftSec: z.number().min(0),
  maxPlayTimeSec: z.number().min(0),
});

export const ScoreConfigFormSchema = z.object({
  gameMode: z.string().min(1, "Game mode is required"),
  version: z.number().min(1, "Version must be at least 1"),
  status: z.enum(["active", "inactive"]),
  driftPointsPerExp: z.number().min(1),
  driftPointExpPerUnit: z.number().min(0),
  longestDriftBaseSeconds: z.number().min(0),
  longestDriftExpPerSecond: z.number().min(0),
  speedBaseSpeed: z.number().min(0),
  speedBaseXp: z.number().min(0),
  speedExponent: z.number().min(0),
  speedCapSpeed: z.number().min(0),
  speedCapXp: z.number().min(0),
  matchWinExp: z.number().min(0),
  matchLossExp: z.number().min(0),
  matchDrawExp: z.number().min(0),
  winStreakTiers: z
    .array(winStreakTierSchema)
    .min(1, "At least one win streak tier is required"),
  firstMatchOfDayExp: z.number().min(0),
  playTimeBaseSeconds: z.number().min(0),
  playTimeExpPerSecond: z.number().min(0),
  softCurrencyRatio: z.number().min(0),
  enablePlayTime: z.boolean(),
  enableMatchResult: z.boolean(),
  enableWinStreak: z.boolean(),
  enableFirstMatchOfDay: z.boolean(),
  enableChallengeExp: z.boolean(),
  inputCaps: inputCapsSchema,
});

export type ScoreConfigFormType = z.infer<typeof ScoreConfigFormSchema>;

export const scoreConfigDefaultValues: ScoreConfigFormType = {
  gameMode: "",
  version: 1,
  status: "inactive",
  driftPointsPerExp: 500,
  driftPointExpPerUnit: 1,
  longestDriftBaseSeconds: 1,
  longestDriftExpPerSecond: 0.5,
  speedBaseSpeed: 60,
  speedBaseXp: 2,
  speedExponent: 3,
  speedCapSpeed: 200,
  speedCapXp: 74,
  matchWinExp: 30,
  matchLossExp: 10,
  matchDrawExp: 15,
  winStreakTiers: [
    { minWins: 2, exp: 5 },
    { minWins: 3, exp: 10 },
    { minWins: 4, exp: 15 },
    { minWins: 5, exp: 20 },
  ],
  firstMatchOfDayExp: 15,
  playTimeBaseSeconds: 1,
  playTimeExpPerSecond: 0.06,
  softCurrencyRatio: 0.1,
  enablePlayTime: false,
  enableMatchResult: true,
  enableWinStreak: true,
  enableFirstMatchOfDay: true,
  enableChallengeExp: false,
  inputCaps: {
    maxDriftScore: 500000,
    maxPeakSpeed: 400,
    maxLongestDriftSec: 600,
    maxPlayTimeSec: 900,
  },
};

export const toScoreConfigPayload = (data: ScoreConfigFormType) => ({
  gameMode: data.gameMode,
  version: data.version,
  status: data.status,
  driftPointsPerExp: data.driftPointsPerExp,
  driftPointExpPerUnit: data.driftPointExpPerUnit,
  longestDriftBaseSeconds: data.longestDriftBaseSeconds,
  longestDriftExpPerSecond: data.longestDriftExpPerSecond,
  speedBaseSpeed: data.speedBaseSpeed,
  speedBaseXp: data.speedBaseXp,
  speedExponent: data.speedExponent,
  speedCapSpeed: data.speedCapSpeed,
  speedCapXp: data.speedCapXp,
  matchWinExp: data.matchWinExp,
  matchLossExp: data.matchLossExp,
  matchDrawExp: data.matchDrawExp,
  winStreakTiers: data.winStreakTiers,
  firstMatchOfDayExp: data.firstMatchOfDayExp,
  playTimeBaseSeconds: data.playTimeBaseSeconds,
  playTimeExpPerSecond: data.playTimeExpPerSecond,
  softCurrencyRatio: data.softCurrencyRatio,
  enablePlayTime: data.enablePlayTime,
  enableMatchResult: data.enableMatchResult,
  enableWinStreak: data.enableWinStreak,
  enableFirstMatchOfDay: data.enableFirstMatchOfDay,
  enableChallengeExp: data.enableChallengeExp,
  inputCaps: data.inputCaps,
});
