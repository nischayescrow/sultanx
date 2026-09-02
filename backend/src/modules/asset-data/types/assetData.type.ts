import { LocalizedTextType } from '../../localization/types/localized.type';
import {
  AssetRarity,
  AssetType,
  CurrencyType,
} from '../schemas/assetData.schema';

export interface AssetMetaDataPayload {
  parentAssetId?: number;
  defaultSkinAssetId?: number;
  plateTier?: string;
  plateDistribution?: string;
  plateOwnershipModel?: string;
  displayNumber?: string;
  globalSupply?: number;
}

export interface AssetMetaDataDoc {
  parentAssetId?: number;
  defaultSkinAssetId?: number;
  plateTier?: string;
  plateDistribution?: string;
  plateOwnershipModel?: string;
  displayNumber?: string;
  globalSupply?: number;
}

export interface AssetDataPayload {
  assetName: LocalizedTextType;
  assetType: AssetType;
  currencyType?: CurrencyType;
  assetId: number;
  description: LocalizedTextType | null;
  rarity?: AssetRarity;
  metaData?: AssetMetaDataPayload;
  isActive: boolean;
}

export interface AssetDataFullDoc
  extends Omit<AssetDataPayload, 'isActive' | 'metaData'> {
  id: string;
  metaData?: AssetMetaDataDoc;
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
