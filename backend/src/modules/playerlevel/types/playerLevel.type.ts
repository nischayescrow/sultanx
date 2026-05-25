import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { ItemType } from '@/modules/reward-item/schemas/reward-item.schema';
import { RewardCurrType } from '@/modules/reward/schemas/reward.schema';

export interface PlayerLevelDocType {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  reward_id: Types.ObjectId;
  reward_name?: string;
  quantity?: number;
  status?: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AllPlayerLevelDoc {
  levelName: string;
  requiredXp: number;
  reward_type: ItemType | RewardCurrType;
  reward_name?: string;
  reward_image_no?: number;
  quantity?: number;
}
