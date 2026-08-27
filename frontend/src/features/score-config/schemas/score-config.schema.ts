import * as z from "zod";
import { DEFAULT_SCOREBOARD_LABEL_EN } from "../score-config.type";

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

const labelsSchema = z.object({
  drift_score: z.string().min(1, "Required"),
  longest_drift_sec: z.string().min(1, "Required"),
  peak_speed: z.string().min(1, "Required"),
  play_time_sec: z.string().min(1, "Required"),
  match_result: z.string().min(1, "Required"),
  win_streak: z.string().min(1, "Required"),
  first_match_of_day: z.string().min(1, "Required"),
  challenge_rewards: z.string().min(1, "Required"),
  total_xp: z.string().min(1, "Required"),
  coins: z.string().min(1, "Required"),
  level_progress: z.string().min(1, "Required"),
  level: z.string().min(1, "Required"),
  reward_title: z.string().min(1, "Required"),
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
  duration: z.number().min(1).optional(),
  intervalTime: z.number().min(1).optional(),
  popUpCountDown: z.number().min(0).optional(),
  inputCaps: inputCapsSchema,
  labels: labelsSchema,
});

export type ScoreConfigFormType = z.infer<typeof ScoreConfigFormSchema>;

export const scoreConfigDefaultLabels: ScoreConfigFormType["labels"] = {
  ...DEFAULT_SCOREBOARD_LABEL_EN,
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
  challenges: data.challenges.map((item) => item.challengeId),
  enablePlayTime: data.enablePlayTime,
  enableMatchResult: data.enableMatchResult,
  enableWinStreak: data.enableWinStreak,
  enableFirstMatchOfDay: data.enableFirstMatchOfDay,
  enableChallengeExp: data.enableChallengeExp,
  duration: data.duration,
  intervalTime: data.intervalTime,
  popUpCountDown: data.popUpCountDown,
  inputCaps: data.inputCaps,
  labels: data.labels,
});
