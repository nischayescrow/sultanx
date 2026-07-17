import type { AssetDataDoc, AssetDataFullDoc } from "../asset-data/asset-data.type";

export const GameDataSource = {
  DEFAULT_SYSTEM: 0,
  STORE_SYSTEM: 1,
  REWARD_SYSTEM: 2,
} as const;

export type GameDataSourceValue =
  (typeof GameDataSource)[keyof typeof GameDataSource];

export interface GameMetaData {
  carRefId?: string;
  carAssetRefId?: string;
  decalAssetIds?: string[];
}

export interface GameDataDoc {
  id: string;
  source: number;
  assetRefId: string;
  assetData: AssetDataDoc;
  assetName: string;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | string | null;
  metaData: GameMetaData;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface GameDataFullDoc {
  id: string;
  source: number;
  assetRefId: string;
  assetData: AssetDataFullDoc;
  quantity: number;
  isConsumable: boolean;
  isTradable: boolean;
  expiresAt: Date | string | null;
  metaData: GameMetaData;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
