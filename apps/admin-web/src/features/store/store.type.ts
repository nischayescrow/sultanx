export interface StoreDoc {
  id: string;
  gameDataId: string;
  assetName: string;
  assetType: string;
  assetId: number;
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
