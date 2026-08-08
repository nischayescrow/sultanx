import { AchievementTaskKey } from '@/modules/achievement/types/achievement.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

export interface UserAchievementTierType {
  requiredTask: string;
  tier: number;
  titleName: string;
  titleAssetId: number;
  progress: number;
  requireAmount: number;
  isCompleted: boolean;
  isNextTitle: boolean;
}

export interface UserAchievementTaskType {
  taskKey: AchievementTaskKey | string;
  name: string;
  achievements: UserAchievementTierType[];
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
  titleName: string;
  titleAssetId: number;
  assetType: AssetType;
}

export type TaskProgressUpdate =
  | { taskKey: AchievementTaskKey; op: 'inc'; delta: number }
  | { taskKey: AchievementTaskKey; op: 'set'; value: number };
