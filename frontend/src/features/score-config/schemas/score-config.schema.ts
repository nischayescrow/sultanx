import * as z from "zod";

const winStreakTierSchema = z.object({
  minWins: z.number().min(1, "Min wins must be at least 1"),
  exp: z.number().min(0, "Exp must be 0 or greater"),
});

const challengeLinkSchema = z.object({
  challengeId: z.string().min(1, "Select a challenge"),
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
  challenges: z.array(challengeLinkSchema),
  enablePlayTime: z.boolean(),
  enableMatchResult: z.boolean(),
  enableWinStreak: z.boolean(),
  enableFirstMatchOfDay: z.boolean(),
  enableChallengeExp: z.boolean(),
  inputCaps: inputCapsSchema,
});

export type ScoreConfigFormType = z.infer<typeof ScoreConfigFormSchema>;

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
  challenges: data.challenges.map((item) => item.challengeId),
  enablePlayTime: data.enablePlayTime,
  enableMatchResult: data.enableMatchResult,
  enableWinStreak: data.enableWinStreak,
  enableFirstMatchOfDay: data.enableFirstMatchOfDay,
  enableChallengeExp: data.enableChallengeExp,
  inputCaps: data.inputCaps,
});
