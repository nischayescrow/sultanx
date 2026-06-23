import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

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

export interface PlayerLevelFullDocType {
  id: string;
  level: number;
  displayName: LocalizedTextType;
  xpToLevel: number;
  reward_id: Types.ObjectId;
  reward_name?: string;
  quantity?: number;
  status: PlayerLevelStatus;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AllPlayerLevelDoc {
  levelName: string;
  requiredXp: number;
  reward_type: AssetType;
  reward_name?: string;
  reward_image_no?: number;
  quantity?: number;
}
