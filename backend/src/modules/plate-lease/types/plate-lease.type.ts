import { PlateLeaseSource } from '../schemas/plate-lease-registry.schema';

export type PlateLeaseDoc = {
  id: string;
  plateAssetId: number;
  holderUserId: string;
  holderPlayerId?: string;
  holderName?: string;
  seasonId: number;
  expiresAt: Date;
  source: PlateLeaseSource;
  isActive: boolean;
  isExpired: boolean;
  createdAt?: Date;
  updatedAt?: Date;
};

export type PlateLeaseFindAllResType = {
  data: PlateLeaseDoc[];
  total: number;
  page: number;
  limit: number;
};

export type ReclaimExpiredResult = {
  reclaimed: number;
  plateAssetIds: number[];
};
