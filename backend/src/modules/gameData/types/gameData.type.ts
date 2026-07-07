import { GameData } from '../schemas/gameData.schema';
import { AssetDataResDoc } from '@/modules/assetData/types/assetData.type';
import { AssetData } from '@/modules/assetData/schemas/assetData.schema';
import { MongoEntity } from '@/types/common.type';

export interface GetGameAssetDataType {
  gameData: MongoEntity<GameData>;
  assetData: AssetDataResDoc;
}

export interface GetGameAssetFullDataType {
  gameData: MongoEntity<GameData>;
  assetData: MongoEntity<AssetData>;
}

export type GameDataPopDocType = Omit<MongoEntity<GameData>, 'assetRefId'> & {
  assetRefId: MongoEntity<AssetData>;
};
