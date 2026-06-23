import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { AchmtProgressDoc } from '../schemas/achievement-progress.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface SingleAchmType {
  assetName: string;
  assetId: number;
  progress: number;
  requireAmount: number;
  isCompleted?: boolean;
  isCurrent: boolean;
}

export interface UserFullAchivementsType {
  name: LocalizedTextType;
  achievements: SingleAchmType[];
  requiredTask: LocalizedTextType;
  achievement_type?: AssetType;
}

export interface UserAchivementsType {
  name: string;
  achievements: SingleAchmType[];
  requiredTask: string;
  achievement_type?: AssetType;
}

export interface CompletedAchmDoc {
  achm_name: string;
  task: string;
  requireAmount: number;
  assetName: string;
  assetType: AssetType;
  assetId: number;
}

export type AchievementDocType = Omit<AchmtProgressDoc, 'id'>;
