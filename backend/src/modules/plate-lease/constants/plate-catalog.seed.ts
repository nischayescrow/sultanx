import {
  PlateDistribution,
  PlateOwnershipModel,
  PlateTier,
} from '@/modules/assetData/schemas/assetData.schema';

/**
 * Reference plate catalog entries for admin seeding / documentation.
 * Assign `assetId` values when inserting into `assetData`.
 */
export const PLATE_CATALOG_SEED = [
  {
    assetId: 9001,
    displayNumber: '1',
    plateTier: PlateTier.ULTRA_RARE,
    plateDistribution: PlateDistribution.AUCTION,
    plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
    globalSupply: 1,
  },
  {
    assetId: 9002,
    displayNumber: 'KING',
    plateTier: PlateTier.ULTRA_RARE,
    plateDistribution: PlateDistribution.AUCTION,
    plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
    globalSupply: 1,
  },
  {
    assetId: 9003,
    displayNumber: '1111',
    plateTier: PlateTier.RARE,
    plateDistribution: PlateDistribution.AUCTION_OR_DROP,
    plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
    globalSupply: 1,
  },
  {
    assetId: 9004,
    displayNumber: '0007',
    plateTier: PlateTier.RARE,
    plateDistribution: PlateDistribution.DROP,
    plateOwnershipModel: PlateOwnershipModel.SEASONAL_LEASE,
    globalSupply: 1,
  },
  {
    assetId: 9101,
    displayNumber: '1212',
    plateTier: PlateTier.MID,
    plateDistribution: PlateDistribution.FIXED,
    plateOwnershipModel: PlateOwnershipModel.PERMANENT,
  },
  {
    assetId: 9102,
    displayNumber: '4582',
    plateTier: PlateTier.MASS,
    plateDistribution: PlateDistribution.FIXED,
    plateOwnershipModel: PlateOwnershipModel.PERMANENT,
  },
] as const;
