import { LocalizedTextType } from '@/modules/localization/types/localized.type';
import { AssetRarity, AssetType } from '../schemas/assetData.schema';

export interface AssetDataResDoc {
  _id: string;
  assetName: string;
  assetType: AssetType;
  assetId: number;
  rarity?: AssetRarity;
  description: string | null;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}
