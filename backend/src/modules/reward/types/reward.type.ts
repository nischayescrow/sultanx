import { Types } from 'mongoose';
import {
  RewardCurrType,
  RewardDocument,
  RewardType,
} from '../schemas/reward.schema';
import { ItemDoc, ItemResDoc } from '@/modules/item/types/item.type';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface RewardDocType {
  id: string;
  reward_type: RewardType;
  item_id?: Types.ObjectId;
  currency_name?: LocalizedTextType;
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

export interface RewardResDocType {
  id: string;
  reward_type: RewardType;
  item_id?: string;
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
  reward: RewardResDocType;
  item?: ItemResDoc;
}

export interface GetRewardItemFullDocType {
  reward: RewardDocument;
  item?: ItemDoc;
}
