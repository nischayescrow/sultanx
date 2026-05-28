import { Types } from 'mongoose';
import { RewardCurrType, RewardType } from '../schemas/reward.schema';
import { RewardItemDoc } from '@/modules/reward-item/types/reward-item.type';

export interface RewardDocType {
  id: string;
  reward_type: RewardType;
  item_id?: Types.ObjectId | string;
  currency_name?: string;
  currency_type?: RewardCurrType;
  image_no: number;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GetRewardItemResType {
  reward: RewardDocType;
  item?: RewardItemDoc;
}
