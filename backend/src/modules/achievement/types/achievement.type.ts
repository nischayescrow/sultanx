import { Types } from 'mongoose';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

/** Stable task keys used on hot path (match progress updates). */
export enum AchievementTaskKey {
  WIN_DUELS = 'WIN_DUELS',
  WIN_IN_ROW = 'WIN_IN_ROW',
  WIN_ELIMINATION = 'WIN_ELIMINATION',
  STAY_TOP_2 = 'STAY_TOP_2',
  PHOTO_SNAPS = 'PHOTO_SNAPS',
  WIN_MICRO_CHALLENGES = 'WIN_MICRO_CHALLENGES',
  DRIFT_POINTS = 'DRIFT_POINTS',
}

/** GameMode.identity strings for achievement modes. */
export const ACHIEVEMENT_MODE_IDENTITY = {
  DriftDual: 'DriftDual',
  Eliminate: 'Eliminate',
  FreeToPlay: 'FreeToPlay',
} as const;

export type AchievementModeIdentity =
  (typeof ACHIEVEMENT_MODE_IDENTITY)[keyof typeof ACHIEVEMENT_MODE_IDENTITY];

export const ACHIEVEMENT_TASK_KEYS = Object.values(AchievementTaskKey);

/** Display order for modes in the client achievement screen. */
export const ACHIEVEMENT_MODE_ORDER: AchievementModeIdentity[] = [
  ACHIEVEMENT_MODE_IDENTITY.DriftDual,
  ACHIEVEMENT_MODE_IDENTITY.Eliminate,
  ACHIEVEMENT_MODE_IDENTITY.FreeToPlay,
];

/** Display order of tasks within each mode. */
export const ACHIEVEMENT_TASK_ORDER_BY_MODE: Record<
  AchievementModeIdentity,
  AchievementTaskKey[]
> = {
  DriftDual: [
    AchievementTaskKey.WIN_DUELS,
    AchievementTaskKey.WIN_IN_ROW,
  ],
  Eliminate: [
    AchievementTaskKey.WIN_ELIMINATION,
    AchievementTaskKey.STAY_TOP_2,
  ],
  FreeToPlay: [
    AchievementTaskKey.PHOTO_SNAPS,
    AchievementTaskKey.WIN_MICRO_CHALLENGES,
    AchievementTaskKey.DRIFT_POINTS,
  ],
};

export interface AchievementTierType {
  tier: number;
  requiredAmount: number;
  requiredTask: LocalizedTextType;
  rewardId: Types.ObjectId | string;
  rewardName?: LocalizedTextType;
  quantity?: number;
}

export interface AchmFullDocType {
  id: string;
  taskKey: AchievementTaskKey;
  name: LocalizedTextType;
  requiredTask: LocalizedTextType;
  gameMode: Types.ObjectId | string;
  tiers: AchievementTierType[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AchmDocType {
  id: string;
  taskKey: AchievementTaskKey;
  name: string;
  requiredTask: string;
  gameMode: Types.ObjectId | string;
  gameModeName?: string;
  tierCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AchievementFindAllResType {
  data: AchmDocType[];
  total: number;
  page: number;
  limit: number;
}
