import type { LocalizedTextType } from "../../types/common.type";

export const RequiredTask = {
  WIN_DUELS: "Win Duels",
  WIN_IN_A_ROW: "Win in a Row",
  WIN_ELIMINATION: "Win Elimination",
  STAY_TOP_2_FULL_MATCH: "Stay Top 2 (full match)",
  PHOTO_SNAPS: "Photo Snaps",
  WIN_MICRO_CHALLENGES: "Win Micro Challenges",
  DRIFT_POINTS: "Drift Points",
  CREDITS_EARNED_LIFETIME: "Credits Earned (Lifetime)",
} as const;

export type RequiredTaskValue =
  (typeof RequiredTask)[keyof typeof RequiredTask];

export const AchievementStatus = {
  INACTIVE: 0,
  ACTIVE: 1,
} as const;

export type AchievementStatusValue =
  (typeof AchievementStatus)[keyof typeof AchievementStatus];

/** English-only list/search row */
export interface AchmDoc {
  id: string;
  name: string;
  gameMode: string | null;
  gameModeName?: string;
  requiredTask: string;
  requiredAmount: number;
  rewardId: string;
  rewardName?: string;
  quantity?: number;
  status: AchievementStatusValue;
  createdAt: string;
  updatedAt: string;
}

/** Full localized find-by-id doc */
export interface AchmFullDoc {
  id: string;
  name: LocalizedTextType;
  gameMode: string | null;
  requiredTask: LocalizedTextType;
  requiredAmount: number;
  rewardId: string;
  rewardName?: LocalizedTextType;
  quantity?: number;
  status: AchievementStatusValue;
  createdAt: string;
  updatedAt: string;
}
