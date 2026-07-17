import { LocalizedTextType } from '../../localization/types/localized.type';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../schemas/assetData.schema';

export interface AssetDataPayload {
  assetName: LocalizedTextType;
  assetType: AssetType;
  currencyType?: CurrencyType;
  assetId: number;
  description: LocalizedTextType | null;
  rarity?: AssetRarity;
  isActive: boolean;
}

export interface AssetDataFullDoc extends Omit<AssetDataPayload, 'isActive'> {
  id: string;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface AssetDataDoc extends Omit<
  AssetDataFullDoc,
  'assetName' | 'description'
> {
  assetName: string;
  description: string | null;
}

export interface AssetDataFindAllResType {
  data: AssetDataDoc[];
  total: number;
  page: number;
  limit: number;
}
