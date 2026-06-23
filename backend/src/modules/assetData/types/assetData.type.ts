import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { AssetRarity, AssetType } from '../schemas/assetData.schema';

export interface AssetDataDoc {
  id: string;
  assetName: LocalizedTextType;
  assetType: AssetType;
  assetId: number;
  rarity?: AssetRarity;
  description: LocalizedTextType | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AssetDataResDoc {
  id: string;
  assetName: string;
  assetType: AssetType;
  assetId: number;
  rarity?: AssetRarity;
  description: string | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
