import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AssetDataService } from '../asset-data/asset-data.service';
import {
  AssetType,
  PlateOwnershipModel,
} from '../asset-data/schemas/assetData.schema';
import { CarConfigService } from '../car-config/car-config.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import { GrantPlateLeaseDto } from './dto/plate-lease.dto';
import { PlateLeaseRegistryRepository } from './repositories/plate-lease-registry.repository';
import {
  PlateLeaseRegistry,
  PlateLeaseSource,
} from './schemas/plate-lease-registry.schema';
import {
  PlateLeaseDoc,
  PlateLeaseFindAllResType,
  ReclaimExpiredResult,
} from './types/plate-lease.type';
import { MongoEntity } from '@/types/common.type';

type PlayerAssetEntry = {
  assetId: number;
  isNew?: boolean;
  expiresAt?: Date | null;
  seasonId?: number | null;
};

@Injectable()
export class PlateLeaseService {
  constructor(
    private readonly leaseRegistryRepo: PlateLeaseRegistryRepository,
    private readonly playerInventoryService: PlayerInventoryService,
    private readonly carConfigService: CarConfigService,
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async findAll(
    limit = 10,
    page = 0,
    activeOnly = false,
  ): Promise<PlateLeaseFindAllResType> {
    const result = await this.leaseRegistryRepo.findAll(limit, page, activeOnly);
    const data = await Promise.all(
      result.data.map((row) => this.toListDocument(row)),
    );

    return { data, total: result.total, page, limit };
  }

  async findById(id: string): Promise<{ data: PlateLeaseDoc }> {
    const row = await this.leaseRegistryRepo.findById(id.trim());
    if (!row) {
      throw new NotFoundException('Plate lease not found!');
    }
    return { data: await this.toListDocument(row) };
  }

  async grantLease(dto: GrantPlateLeaseDto): Promise<{ message: string }> {
    if (new Date(dto.expiresAt) <= new Date()) {
      throw new BadRequestException('Lease expiry must be in the future!');
    }

    await this.assertSeasonalLeasePlate(dto.plateAssetId);

    const active = await this.leaseRegistryRepo.findActiveByPlateAssetId(
      dto.plateAssetId,
    );
    if (active && String(active.holderUserId) !== dto.userId) {
      await this.revokeLease(String(active.holderUserId), dto.plateAssetId);
    }

    const inventory = await this.playerInventoryService.requireByUserId(
      dto.userId,
    );

    const plates = [
      ...((inventory.ownPlateNumbers as PlayerAssetEntry[] | undefined) ?? []),
    ];
    const entry: PlayerAssetEntry = {
      assetId: dto.plateAssetId,
      isNew: true,
      expiresAt: dto.expiresAt,
      seasonId: dto.seasonId,
    };

    const index = plates.findIndex((p) => p.assetId === dto.plateAssetId);
    if (index >= 0) {
      plates[index] = entry;
    } else {
      plates.push(entry);
    }

    await this.playerInventoryService.updateById(String(inventory._id), {
      ownPlateNumbers: plates,
    });

    await this.leaseRegistryRepo.upsertActive({
      plateAssetId: dto.plateAssetId,
      holderUserId: dto.userId,
      seasonId: dto.seasonId,
      expiresAt: dto.expiresAt,
      source: dto.source,
    });

    await this.invalidateInventoryCache(dto.userId);
    return { message: 'Plate lease granted successfully' };
  }

  async revokeByPlateAssetId(
    plateAssetId: number,
  ): Promise<{ message: string }> {
    const active = await this.leaseRegistryRepo.findActiveByPlateAssetId(
      plateAssetId,
    );
    if (!active) {
      throw new NotFoundException('No active lease found for this plate!');
    }

    return this.revokeLease(String(active.holderUserId), plateAssetId);
  }

  async revokeLease(
    userId: string,
    plateAssetId: number,
  ): Promise<{ message: string }> {
    const inventory = await this.playerInventoryService.findByUserId(userId);
    if (inventory) {
      const plates = (
        (inventory.ownPlateNumbers as PlayerAssetEntry[] | undefined) ?? []
      ).filter((p) => p.assetId !== plateAssetId);

      const prevPlates =
        (inventory.ownPlateNumbers as PlayerAssetEntry[] | undefined) ?? [];

      if (plates.length !== prevPlates.length) {
        await this.playerInventoryService.updateById(String(inventory._id), {
          ownPlateNumbers: plates,
        });
      }
    }

    await this.carConfigService.clearPlateEquip(userId, plateAssetId);
    await this.leaseRegistryRepo.deactivate(plateAssetId);
    await this.invalidateInventoryCache(userId);

    return { message: 'Plate lease revoked successfully' };
  }

  /** Frees every plate a user holds (called before the user is deleted). */
  async releaseAllForUser(userId: string): Promise<number> {
    const leases = await this.leaseRegistryRepo.findActiveByHolder(userId);
    for (const lease of leases) {
      await this.revokeLease(userId, lease.plateAssetId);
    }
    return leases.length;
  }

  async reclaimExpiredLeases(asOf: Date = new Date()): Promise<{
    data: ReclaimExpiredResult;
  }> {
    const expired = await this.leaseRegistryRepo.findExpiredActive(asOf);
    const plateAssetIds: number[] = [];

    for (const lease of expired) {
      await this.revokeLease(String(lease.holderUserId), lease.plateAssetId);
      plateAssetIds.push(lease.plateAssetId);
    }

    return {
      data: { reclaimed: plateAssetIds.length, plateAssetIds },
    };
  }

  private async assertSeasonalLeasePlate(plateAssetId: number): Promise<void> {
    const doc = await this.assetDataService.findByTypeAndAssetId(
      AssetType.NUMBER_PLATE_NUMBER,
      plateAssetId,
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

  private async toListDocument(
    row: MongoEntity<PlateLeaseRegistry>,
  ): Promise<PlateLeaseDoc> {
    let holderPlayerId: string | undefined;
    let holderName: string | undefined;

    try {
      const user = await this.userService.findById(String(row.holderUserId));
      holderPlayerId = user.data.playerId;
      holderName = [user.data.firstName, user.data.lastName]
        .filter(Boolean)
        .join(' ');
    } catch {
      // holder may have been deleted
    }

    const now = new Date();
    return {
      id: String(row._id),
      plateAssetId: row.plateAssetId,
      holderUserId: String(row.holderUserId),
      holderPlayerId,
      holderName,
      seasonId: row.seasonId,
      expiresAt: row.expiresAt,
      source: row.source,
      isActive: row.isActive,
      isExpired: row.isActive && new Date(row.expiresAt) <= now,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async invalidateInventoryCache(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.delPattern(`playerInventoryData:user:${userId}:*`),
      this.redisService.del(`carConfigData:user:${userId}`),
    ]);
  }
}

export { PlateLeaseSource };
