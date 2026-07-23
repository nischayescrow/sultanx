import { AssetDataResDoc } from '@/modules/assetData/types/assetData.type';
import { MongoEntity } from '@/types/common.type';
import { GameData } from '@/modules/gameData/schemas/gameData.schema';
import { Store } from '../schemas/store.schema';
import {
  AssetRarity,
  AssetType,
} from '@/modules/assetData/schemas/assetData.schema';

export interface StoreComboAssetInfo {
  assetRefId: string;
  quantity: number;
  assetName?: string;
  assetType?: AssetType;
  assetId?: number;
  rarity?: AssetRarity;
}

export interface StoreListItemType {
  store: MongoEntity<Store>;
  gameData: MongoEntity<GameData>;
  assetData: AssetDataResDoc;
  includedAssets?: StoreComboAssetInfo[];
}
