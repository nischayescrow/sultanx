import { GameData } from '../schemas/gameData.schema';
import { AssetDataResDoc } from '@/modules/assetData/types/assetData.type';
import {
  AssetData,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';

export interface GetGameAssetDataType {
  gameData: MongoEntity<GameData>;
  assetData: AssetDataResDoc;
}

/** Minimal asset info for reward UIs (daily reward, etc.) */
export interface GameDataAssetInfoType {
  gameDataId: string;
  assetType: AssetType;
  assetId: number;
}

export interface GetGameAssetFullDataType {
  gameData: MongoEntity<GameData>;
  assetData: MongoEntity<AssetData>;
}

export type GameDataPopDocType = Omit<MongoEntity<GameData>, 'assetRefId'> & {
  assetRefId: MongoEntity<AssetData>;
};
