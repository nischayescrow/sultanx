import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

export interface UserAchievementTierType {
  requiredTask: string;
  tier: number;
  assetName: string;
  assetId: number;
  progress: number;
  requireAmount: number;
  isCompleted: boolean;
  isNextReward: boolean;
  /** M14 (PRG-13): `bronze` … `royal`. */
  tierName?: string;
  /** M14: the tier's Player Title id (`TTL-###`, `ach_defs`). */
  titleId?: string | null;
  /** M14: RC with the tier (`economy.ach_tier_rc`, Achievements R2). */
  rc?: number;
}

export interface UserAchievementTaskType {
  taskKey: AchievementTaskKey | string;
  name: string;
  achievements: UserAchievementTierType[];
  /** M14 (PRG-13): `ACH-###` from `ach_defs`; null when the key has no def. */
  achId?: string | null;
}

export interface UserAchievementsModeType {
  gameModeIdentity: string;
  tasks: UserAchievementTaskType[];
}

export interface CompletedAchmDoc {
  taskKey: string;
  achm_name: string;
  requiredTask: string;
  tier: number;
  requireAmount: number;
  assetName: string;
  assetId: number;
  assetType: AssetType;
}

export type TaskProgressUpdate =
  | { taskKey: AchievementTaskKey; op: 'inc'; delta: number }
  | { taskKey: AchievementTaskKey; op: 'set'; value: number };
