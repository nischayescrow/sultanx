import * as z from "zod";
import { DEFAULT_SCOREBOARD_LABEL_EN } from "../score-config.type";

const winStreakTierSchema = z.object({
  minWins: z.number({ error: "Min wins is required" }).min(1, "Min wins must be at least 1"),
  exp: z.number({ error: "Exp is required" }).min(0, "Exp must be 0 or greater"),
});

const challengeLinkSchema = z.object({
  challengeId: z.string().optional(),
});

const maxDriftScoreByRoomSchema = z.object({
  online: z.number({ error: "Required" }).min(0),
  customPublic: z.number({ error: "Required" }).min(0),
  customPrivate: z.number({ error: "Required" }).min(0),
  training: z.number({ error: "Required" }).min(0),
});

const inputCapsSchema = z.object({
  maxDriftScore: z.number({ error: "Required" }).min(0),
  maxDriftScoreByRoom: maxDriftScoreByRoomSchema,
  maxPeakSpeed: z.number({ error: "Required" }).min(0),
  maxLongestDriftSec: z.number({ error: "Required" }).min(0),
  maxPlayTimeSec: z.number({ error: "Required" }).min(0),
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

const scoreConfigFormObject = z.object({
  gameMode: z.string().min(1, "Game mode is required"),
  version: z.number({ error: "Version is required" }).min(1, "Version must be at least 1"),
  status: z.enum(["active", "inactive"]),
  driftPointsPerExp: z.number({ error: "Required" }).min(1),
  driftPointExpPerUnit: z.number({ error: "Required" }).min(0),
  longestDriftBaseSeconds: z.number({ error: "Required" }).min(0),
  longestDriftExpPerSecond: z.number({ error: "Required" }).min(0),
  speedBaseSpeed: z.number({ error: "Required" }).min(0),
  speedBaseXp: z.number({ error: "Required" }).min(0),
  speedExponent: z.number({ error: "Required" }).min(0),
  speedCapSpeed: z.number({ error: "Required" }).min(0),
  speedCapXp: z.number({ error: "Required" }).min(0),
  matchWinExp: z.number({ error: "Required" }).min(0),
  matchLossExp: z.number({ error: "Required" }).min(0),
  matchDrawExp: z.number({ error: "Required" }).min(0),
  winStreakTiers: z
    .array(winStreakTierSchema)
    .min(1, "At least one win streak tier is required"),
  firstMatchOfDayExp: z.number({ error: "Required" }).min(0),
  playTimeBaseSeconds: z.number({ error: "Required" }).min(0),
  playTimeExpPerSecond: z.number({ error: "Required" }).min(0),
  softCurrencyRatio: z.number({ error: "Required" }).min(0),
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

export const ScoreConfigFormSchema = scoreConfigFormObject.superRefine(
  (data, ctx) => {
    if (!data.enableChallengeExp) return;

    data.challenges.forEach((item, index) => {
      if (!item.challengeId?.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Select a challenge or remove the empty row",
          path: ["challenges", index, "challengeId"],
        });
      }
    });
  },
);

export type ScoreConfigFormType = z.infer<typeof scoreConfigFormObject>;

export const scoreConfigDefaultLabels: ScoreConfigFormType["labels"] = {
  ...DEFAULT_SCOREBOARD_LABEL_EN,
};

/** Empty add-form state — numeric fields at 0, toggles off, no backend defaults. */
export const scoreConfigEmptyValues: ScoreConfigFormType = {
  gameMode: "",
  version: 0,
  status: "inactive",
  driftPointsPerExp: 0,
  driftPointExpPerUnit: 0,
  longestDriftBaseSeconds: 0,
  longestDriftExpPerSecond: 0,
  speedBaseSpeed: 0,
  speedBaseXp: 0,
  speedExponent: 0,
  speedCapSpeed: 0,
  speedCapXp: 0,
  matchWinExp: 0,
  matchLossExp: 0,
  matchDrawExp: 0,
  winStreakTiers: [{ minWins: 0, exp: 0 }],
  firstMatchOfDayExp: 0,
  playTimeBaseSeconds: 0,
  playTimeExpPerSecond: 0,
  softCurrencyRatio: 0,
  challenges: [],
  enablePlayTime: false,
  enableMatchResult: false,
  enableWinStreak: false,
  enableFirstMatchOfDay: false,
  enableChallengeExp: false,
  duration: undefined,
  intervalTime: undefined,
  popUpCountDown: undefined,
  inputCaps: {
    maxDriftScore: 0,
    maxDriftScoreByRoom: {
      online: 0,
      customPublic: 0,
      customPrivate: 0,
      training: 0,
    },
    maxPeakSpeed: 0,
    maxLongestDriftSec: 0,
    maxPlayTimeSec: 0,
  },
  labels: {
    drift_score: "",
    longest_drift_sec: "",
    peak_speed: "",
    play_time_sec: "",
    match_result: "",
    win_streak: "",
    first_match_of_day: "",
    challenge_rewards: "",
    total_xp: "",
    coins: "",
    level_progress: "",
    level: "",
    reward_title: "",
  },
};

/** Matches backend ScoreConfig schema defaults (used when edit load / feature-flag fallbacks). */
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
  challenges: [],
  enablePlayTime: false,
  enableMatchResult: true,
  enableWinStreak: true,
  enableFirstMatchOfDay: true,
  enableChallengeExp: false,
  duration: undefined,
  intervalTime: undefined,
  popUpCountDown: undefined,
  inputCaps: {
    maxDriftScore: 500000,
    maxDriftScoreByRoom: {
      online: 500000,
      customPublic: 500000,
      customPrivate: 500000,
      training: 500000,
    },
    maxPeakSpeed: 400,
    maxLongestDriftSec: 600,
    maxPlayTimeSec: 900,
  },
  labels: { ...scoreConfigDefaultLabels },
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
  challenges: data.enableChallengeExp
    ? data.challenges
        .map((item) => item.challengeId?.trim())
        .filter((id): id is string => Boolean(id))
    : [],
  enablePlayTime: data.enablePlayTime,
  enableMatchResult: data.enableMatchResult,
  enableWinStreak: data.enableWinStreak,
  enableFirstMatchOfDay: data.enableFirstMatchOfDay,
  enableChallengeExp: data.enableChallengeExp,
  duration: data.enableChallengeExp ? data.duration : undefined,
  intervalTime: data.enableChallengeExp ? data.intervalTime : undefined,
  popUpCountDown: data.enableChallengeExp ? data.popUpCountDown : undefined,
  inputCaps: data.inputCaps,
  labels: data.labels,
});

/** First validation message for toast display. */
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
