import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { CarConfigRepository } from '../car-config/repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import { AssetDataService } from '../assetData/assetData.service';
import {
  AssetType,
  PlateOwnershipModel,
} from '../assetData/schemas/assetData.schema';
import { assetRefKey } from '../assetData/assetData.service';
import { PlayerAsset } from '../player-inventory/schema/player-inventory.schema';
import { PlateLeaseRegistryRepository } from './repositories/plate-lease-registry.repository';
import { PlateLeaseSource } from './schemas/plate-lease-registry.schema';
import { isOwnedPlateValid } from './utils/plate-asset.util';

export type GrantPlateLeaseParams = {
  userId: string;
  plateAssetId: number;
  seasonId: number;
  expiresAt: Date;
  source: PlateLeaseSource;
};

@Injectable()
export class PlateLeaseService {
  constructor(
    private readonly leaseRegistryRepo: PlateLeaseRegistryRepository,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInventoryService: PlayerInventoryService,
    @Inject(forwardRef(() => CarConfigRepository))
    private readonly carConfigRepo: CarConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
  ) {}

  async grantLease(params: GrantPlateLeaseParams): Promise<{ status: true }> {
    if (params.expiresAt <= new Date()) {
      throw new BadRequestException('Lease expiry must be in the future!');
    }

    await this.assertSeasonalLeasePlate(params.plateAssetId);

    const active = await this.leaseRegistryRepo.findActiveByPlateAssetId(
      params.plateAssetId,
    );

    if (
      active &&
      String(active.holderUserId) !== params.userId
    ) {
      await this.revokeLease(String(active.holderUserId), params.plateAssetId);
    }

    const inventory =
      await this.playerInventoryService.findByUserIdMongoDoc(params.userId);

    const plates = [...(inventory.ownPlateNumbers ?? [])];
    const entry: PlayerAsset = {
      assetId: params.plateAssetId,
      isNew: true,
      expiresAt: params.expiresAt,
      seasonId: params.seasonId,
    };

    const index = plates.findIndex(
      (plate) => plate.assetId === params.plateAssetId,
    );
    if (index >= 0) {
      plates[index] = entry;
    } else {
      plates.push(entry);
    }

    await this.playerInventoryService.updateById(String(inventory._id), {
      ownPlateNumbers: plates,
    });

    await this.leaseRegistryRepo.upsertActive({
      plateAssetId: params.plateAssetId,
      holderUserId: params.userId,
      seasonId: params.seasonId,
      expiresAt: params.expiresAt,
      source: params.source,
    });

    return { status: true };
  }

  async revokeLease(
    userId: string,
    plateAssetId: number,
  ): Promise<{ status: true }> {
    const inventory =
      await this.playerInventoryService.findByUserIdMongoDoc(userId);

    const plates = (inventory.ownPlateNumbers ?? []).filter(
      (plate) => plate.assetId !== plateAssetId,
    );

    if (plates.length !== (inventory.ownPlateNumbers ?? []).length) {
      await this.playerInventoryService.updateById(String(inventory._id), {
        ownPlateNumbers: plates,
      });
    }

    await this.clearPlateFromAllCarConfigs(userId, plateAssetId);
    await this.leaseRegistryRepo.deactivate(plateAssetId);

    return { status: true };
  }

  /** Reclaim every expired active lease (season-end cron). */
  async reclaimExpiredLeases(asOf: Date = new Date()): Promise<{
    reclaimed: number;
    plateAssetIds: number[];
  }> {
    const expired = await this.leaseRegistryRepo.findExpiredActive(asOf);
    const plateAssetIds: number[] = [];

    for (const lease of expired) {
      await this.revokeLease(String(lease.holderUserId), lease.plateAssetId);
      plateAssetIds.push(lease.plateAssetId);
    }

    return { reclaimed: plateAssetIds.length, plateAssetIds };
  }

  assertOwnedPlateValid(
    plates: PlayerAsset[] | undefined,
    plateAssetId: number,
  ): void {
    if (!isOwnedPlateValid(plates, plateAssetId)) {
      throw new BadRequestException(
        `Plate ${plateAssetId} is not owned or has expired!`,
      );
    }
  }

  private async assertSeasonalLeasePlate(plateAssetId: number): Promise<void> {
    const docs = await this.assetDataService.fetchFullDocs([
      { assetType: AssetType.NUMBER_PLATE_NUMBER, assetId: plateAssetId },
    ]);
    const doc = docs.get(
      assetRefKey(AssetType.NUMBER_PLATE_NUMBER, plateAssetId),
    );

    if (!doc) {
      throw new BadRequestException(
        `Plate catalog entry ${plateAssetId} not found!`,
      );
    }

    if (
      doc.metaData?.plateOwnershipModel &&
      doc.metaData.plateOwnershipModel !== PlateOwnershipModel.SEASONAL_LEASE
    ) {
      throw new BadRequestException(
        `Plate ${plateAssetId} is not a seasonal-lease plate!`,
      );
    }
  }

  private async clearPlateFromAllCarConfigs(
    userId: string,
    plateAssetId: number,
  ): Promise<void> {
    const modified = await this.carConfigRepo.clearPlateEquip(
      userId,
      plateAssetId,
    );

    if (modified < 1) {
      return;
    }

    const userConfigs = await this.carConfigRepo.findByUserId(userId);
    await Promise.all([
      this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
      this.redisService.delLangKeys(`playerInventoryData:user:${userId}`),
    ]);
  }
}

export { PlateLeaseSource };
