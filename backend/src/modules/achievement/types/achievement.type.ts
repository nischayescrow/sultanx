import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { Types } from 'mongoose';
import { AchievementStatus } from '../schemas/achievement.schema';

export interface AchmFullDocType {
  id: string;
  name: LocalizedTextType;
  gameMode: Types.ObjectId | string | null;
  requiredTask: LocalizedTextType;
  requiredAmount: number;
  rewardId: Types.ObjectId | string;
  rewardName?: LocalizedTextType;
  quantity?: number;
  status: AchievementStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AchmDocType {
  id: string;
  name: string;
  gameMode: Types.ObjectId | string | null;
  gameModeName?: string;
  requiredTask: string;
  requiredAmount: number;
  rewardId: Types.ObjectId | string;
  rewardName?: string;
  quantity?: number;
  status: AchievementStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AchievementFindAllResType {
  data: AchmDocType[];
  total: number;
  page: number;
  limit: number;
}
