import { Types } from 'mongoose';
import { AssetDataDoc } from '../../asset-data/types/assetData.type';

export interface StorePayload {
  gameDataId: Types.ObjectId;
  rcPrice?: number;
  rgPrice?: number;
  isFree: boolean;
  isLimited: boolean;
  discountPercent?: number;
  sortOrder: number;
  isActive: boolean;
}

export interface StoreDoc {
  id: string;
  gameDataId: string;
  assetName: string;
  assetType: string;
  assetId: number;
  assetData?: AssetDataDoc;
  rcPrice?: number;
  rgPrice?: number;
  isFree: boolean;
  isLimited: boolean;
  discountPercent?: number;
  sortOrder: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface StoreFullDoc {
  id: string;
  gameDataId: string;
  assetName: string;
  assetType: string;
  assetId: number;
  assetData?: AssetDataDoc;
  rcPrice?: number;
  rgPrice?: number;
  isFree: boolean;
  isLimited: boolean;
  discountPercent?: number;
  sortOrder: number;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface StoreFindAllResType {
  data: StoreDoc[];
  total: number;
  page: number;
  limit: number;
}
