import type { LocalizedTextType } from "../../types/common.type";

export interface AssetMetaData {
  parentAssetId?: number;
  defaultSkinAssetId?: number;
}

export interface AssetDataDoc {
  id: string;
  assetName: string;
  assetType: string;
  currencyType?: number;
  assetId: number;
  rarity?: string;
  description: string | null;
  metaData?: AssetMetaData;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AssetDataFullDoc {
  id: string;
  assetName: LocalizedTextType;
  assetType: string;
  currencyType?: number;
  assetId: number;
  rarity?: string;
  description: LocalizedTextType | null;
  metaData?: AssetMetaData;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
