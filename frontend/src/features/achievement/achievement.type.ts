import type { LocalizedTextType } from "../../types/common.type";

/** Stable task keys used on hot path (match progress updates). */
export const AchievementTaskKey = {
  WIN_DUELS: "WIN_DUELS",
  WIN_IN_ROW: "WIN_IN_ROW",
  WIN_ELIMINATION: "WIN_ELIMINATION",
  STAY_TOP_2: "STAY_TOP_2",
  PHOTO_SNAPS: "PHOTO_SNAPS",
  WIN_MICRO_CHALLENGES: "WIN_MICRO_CHALLENGES",
  DRIFT_POINTS: "DRIFT_POINTS",
} as const;

export type AchievementTaskKeyValue =
  (typeof AchievementTaskKey)[keyof typeof AchievementTaskKey];

export interface AchievementTierDoc {
  tier: number;
  requiredAmount: number;
  requiredTask: string;
  rewardId: string;
  rewardName?: string;
  quantity?: number;
}

export interface AchievementTierFullDoc {
  tier: number;
  requiredAmount: number;
  requiredTask: LocalizedTextType;
  rewardId: string;
  rewardName?: LocalizedTextType;
  quantity?: number;
}

/** English-only list/search row */
export interface AchmDoc {
  id: string;
  taskKey: AchievementTaskKeyValue;
  name: string;
  requiredTask: string;
  gameMode: string;
  gameModeName?: string;
  tierCount: number;
  createdAt: string;
  updatedAt: string;
}

/** Full localized find-by-id doc */
export interface AchmFullDoc {
  id: string;
  taskKey: AchievementTaskKeyValue;
  name: LocalizedTextType;
  requiredTask: LocalizedTextType;
  gameMode: string;
  tiers: AchievementTierFullDoc[];
  createdAt: string;
  updatedAt: string;
}
