import type { AssetDataDoc, AssetDataFullDoc } from "../asset-data/asset-data.type";

export const GameDataSource = {
  DEFAULT_SYSTEM: 0,
  STORE_SYSTEM: 1,
  REWARD_SYSTEM: 2,
} as const;

export type GameDataSourceValue =
  (typeof GameDataSource)[keyof typeof GameDataSource];

export interface GameDataComboItem {
  assetRefId: string;
  quantity: number;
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
  metaData: Record<string, never>;
  comboItems?: GameDataComboItem[];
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
  metaData: Record<string, never>;
  comboItems?: GameDataComboItem[];
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
