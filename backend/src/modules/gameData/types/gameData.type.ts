import { Types } from 'mongoose';
import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import {
  CurrencyType,
  GameData,
  GameDataDocument,
  GameDataSource,
} from '../schemas/gameData.schema';
import { AssetDataResDoc } from '@/modules/assetData/types/assetData.type';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';

export interface GameDataDocType {
  id: string;
  source: GameDataSource;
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

export interface GetGameAssetDataType {
  gameData: MongoEntity<GameData>;
  assetData: AssetDataResDoc;
}

export interface GetGameAssetFullDataType {
  gameData: MongoEntity<GameData>;
  assetData: MongoEntity<AssetData>;
}
