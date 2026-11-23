import { Types } from 'mongoose';
import { LocalizedTextType } from '../../localization/types/localized.type';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../../asset-data/schemas/assetData.schema';
import { GameDataSource } from '../../game-data/schemas/gameData.schema';
import { GameDataTrxnType } from '../schemas/game-data-transaction.schema';

export interface GameDataTrxnPayload {
  userId: Types.ObjectId;
  source: GameDataSource;
  assetName: LocalizedTextType;
  assetType: AssetType;
  currencyType?: CurrencyType;
  assetId: number;
  assetDescription: LocalizedTextType | null;
  rarity?: AssetRarity;
  quantity: number;
  transactionType: GameDataTrxnType;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | null;
}

export interface GameDataTrxnFullDoc {
  id: string;
  userId: string;
  source: GameDataSource;
  assetName: LocalizedTextType;
  assetType: AssetType;
  currencyType?: CurrencyType;
  assetId: number;
  assetDescription: LocalizedTextType | null;
  rarity?: AssetRarity;
  quantity: number;
  transactionType: GameDataTrxnType;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | null;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameDataTrxnDoc extends Omit<
  GameDataTrxnFullDoc,
  'assetName' | 'assetDescription'
> {
  assetName: string;
  assetDescription: string | null;
}

export interface GameDataTrxnFindAllResType {
  data: GameDataTrxnDoc[];
  total: number;
  page: number;
  limit: number;
}

export interface GameDataTrxnFindByUserIdResType {
  data: GameDataTrxnDoc[];
}
