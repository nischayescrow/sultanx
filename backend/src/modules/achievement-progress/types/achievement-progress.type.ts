import { AssetType } from '@/modules/asset-data/schemas/assetData.schema';
import { AchievementProgressDocument } from '../schemas/achievement-progress.schema';

export interface SingleAchievementProgress {
  assetName: string;
  assetId: number;
  progress: number;
  requiredAmount: number;
  isCompleted: boolean;
  isCurrent: boolean;
}

export interface UserAchievement {
  name: string;
  achievements: SingleAchievementProgress[];
  requiredTask: string;
  achievementType?: AssetType;
}

export interface CompletedAchievement {
  achievementName: string;
  task: string;
  requiredAmount: number;
  assetName: string;
  assetType: AssetType;
  assetId: number;
}

export interface AchievementSeedResult {
  usersProcessed: number;
  achievementsProcessed: number;
  upserted: number;
}

export type AchievementProgressDocumentType = Omit<
  AchievementProgressDocument,
  'id'
>;

// DriftGame-compatible aliases.
export type SingleAchmType = SingleAchievementProgress;
export type UserAchivementsType = UserAchievement;
export type UserFullAchivementsType = UserAchievement;
export type CompletedAchmDoc = CompletedAchievement;
export type AchievementDocType = AchievementProgressDocumentType;
