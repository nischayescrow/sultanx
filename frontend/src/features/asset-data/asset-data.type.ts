import type { LocalizedTextType } from "../../types/common.type";

export interface AssetDataDoc {
  id: string;
  assetName: string;
  assetType: string;
  currencyType?: number;
  assetId: number;
  rarity?: string;
  description: string | null;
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
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
