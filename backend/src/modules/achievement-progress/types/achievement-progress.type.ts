import { ItemType } from '@/modules/reward-item/schemas/reward-item.schema';
import {
  RewardCurrType,
  RewardType,
} from '@/modules/reward/schemas/reward.schema';

export interface UserAchivementsType {
  name: string;
  achievements: {
    reward_id: string;
    reward_name: string;
    reward_type?: RewardType;
    progress: number;
    requireAmount: number;
    isCompleted?: boolean;
    isCurrent: boolean;
  }[];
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
