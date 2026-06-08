import { Types } from 'mongoose';
import { RewardCurrType, RewardType } from '../schemas/reward.schema';
import { ItemType } from '@/modules/item/schemas/item.schema';
import { LocalizedText } from '@/modules/localization/schema/localizedText.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';

export interface RewardDocType {
  id: string;
  reward_type: RewardType;
  item_id?: Types.ObjectId;
  item_name?: string;
  item_type?: ItemType;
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

export interface RewardFullDocType {
  id: string;
  reward_type: RewardType;
  item_id?: Types.ObjectId;
  item_name?: LocalizedTextType;
  item_type?: ItemType;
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

export interface RewardDocPayload {
  reward_type: RewardType;
  item_id?: string;
  currency?: {
    name: LocalizedText;
    type: RewardCurrType;
  };
  image_no: number;
  quantity: number;
  isConsumable?: boolean;
  isTradable?: boolean;
  expiresAt?: Date | null;
  isActive?: boolean;
}
