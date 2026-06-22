import { ItemType } from '@/modules/assetData/schemas/item.schema';
import { RewardCurrType } from '@/modules/gameData/schemas/gameData.schema';
import { AchmtProgressDoc } from '../schemas/achievement-progress.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface SingleAchmType {
  reward_name: string;
  reward_image_no: number;
  progress: number;
  requireAmount: number;
  isCompleted?: boolean;
  isCurrent: boolean;
}

export interface UserFullAchivementsType {
  name: LocalizedTextType;
  achievements: SingleAchmType[];
  requiredTask: LocalizedTextType;
  achievement_type?: ItemType;
}

export interface UserAchivementsType {
  name: string;
  achievements: SingleAchmType[];
  requiredTask: string;
  achievement_type?: ItemType;
}

export interface CompletedAchmDoc {
  achm_name: string;
  task: string;
  requireAmount: number;
  reward_name: string;
  reward_id: string;
  reward_type: ItemType | RewardCurrType;
}

export type AchievementDocType = Omit<AchmtProgressDoc, 'id'>;
