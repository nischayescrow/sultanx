import {
  AssetType,
  PlateDistribution,
  PlateOwnershipModel,
  PlateTier,
} from '@/modules/asset-data/schemas/assetData.schema';

export const PLATE_CATALOG_SEED = [
  {
    assetId: 9001,
    displayNumber: '1',
    plateTier: PlateTier.ULTRA_RARE,
    plateDistribution: PlateDistribution.AUCTION,
    plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
    globalSupply: 1,
    assetName: { en: 'Plate #1', ar: 'لوحة 1' },
  },
] as const;

export const DEMO_PLATE_ASSET_ID = 9001;
export const DEMO_PLATE_ASSET_TYPE = AssetType.NUMBER_PLATE_NUMBER;
