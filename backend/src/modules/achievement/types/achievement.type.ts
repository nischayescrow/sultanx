import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import { Types } from 'mongoose';

export interface AchmDocType {
  _id: string;
  name: string;
  game_mode: Types.ObjectId | string;
  requiredTask: string;
  requiredAmount: number;
  reward_id: Types.ObjectId | string;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AchievementDocWithAssetType {
  _id: string;
  name: string;
  requiredTask: string;
  requiredAmount: number;
  assetName: string;
  assetId: number;
  assetType: AssetType;
}
