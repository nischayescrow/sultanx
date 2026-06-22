import { Types } from 'mongoose';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { CurrencyType, SystemType } from '../schemas/gameData.schema';
import {
  AssetDataDoc,
  AssetDataResDoc,
} from '@/modules/assetData/types/assetData.type';

export interface GameDataDocType {
  id: string;
  systemType: SystemType;
  assetRefId?: Types.ObjectId;
  currencyType?: CurrencyType;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GetRewardItemResType {
  gameData: GameDataDocType;
  assetData: AssetDataResDoc;
}

export interface GetRewardItemFullDocType {
  gameData: GameDataDocType;
  assetData: AssetDataDoc;
}
