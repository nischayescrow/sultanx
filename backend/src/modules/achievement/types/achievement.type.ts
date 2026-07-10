import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';

export interface AchmFullDocType {
  id: string;
  name: LocalizedTextType;
  game_mode?: Types.ObjectId | string | null;
  requiredTask: LocalizedTextType;
  requiredAmount: number;
  reward_id: Types.ObjectId | string;
  reward_name?: string;
  quantity?: number;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AchmDocType {
  id: string;
  name: string;
  gameMode?: Types.ObjectId | string | null;
  requiredTask: string;
  requiredAmount: number;
  rewardId: Types.ObjectId | string;
  rewardName?: string;
  quantity?: number;
  createdAt?: Date;
  updatedAt?: Date;
}
