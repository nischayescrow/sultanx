import { Types } from 'mongoose';
import { RewardCurrType, RewardType } from '../schemas/reward.schema';
import { ItemType } from '@/modules/reward-item/schemas/reward-item.schema';

export interface RewardDocType {
  id: string;
  reward_type: RewardType;
  item_id?: Types.ObjectId;
  item_name?: string;
  item_type?: ItemType;
  currency_name?: string;
  currency_type?: RewardCurrType;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
