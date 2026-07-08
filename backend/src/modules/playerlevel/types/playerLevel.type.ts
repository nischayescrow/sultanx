import { Types } from 'mongoose';
import { PlayerLevelStatus } from '../schemas/playerLevel.schema';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

export interface PlayerLevelDocType {
  id: string;
  level: number;
  displayName: string;
  xpToLevel: number;
  rewardId: Types.ObjectId;
  status: PlayerLevelStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface AllPlayerLevelDoc {
  levelName: string;
  requiredXp: number;
  reward_type: AssetType;
  reward_name?: string;
  reward_image_no?: number;
  quantity?: number;
}

export type AllLevelDocType = AllPlayerLevelDoc & { level: number };
