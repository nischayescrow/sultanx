import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { GameApiService } from '@/modules/game-api/game-api.service';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity } from '@/types/common.type';
import { AssetDataService } from '../asset-data/asset-data.service';
import {
  AssetType,
  PlateDistribution,
  PlateOwnershipModel,
} from '../asset-data/schemas/assetData.schema';
import { RedisService } from '../redis/redis.service';
import { SeasonService } from '../season/season.service';
import {
  CreatePlateAuctionDto,
  UpdatePlateAuctionDto,
} from './dto/plate-auction.dto';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateAuction } from './schemas/plate-auction.schema';
import {
  PLATE_AUCTION_CACHE_KEYS,
  PLATE_AUCTION_DEFAULTS,
} from './constants/plate-auction.constants';
import {
  PlateAuctionDoc,
  PlateAuctionFindAllResType,
  PlateAuctionStatus,
} from './types/plate-auction.type';

@Injectable()
export class PlateAuctionService {
  constructor(
    private readonly auctionRepo: PlateAuctionRepository,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    private readonly redisService: RedisService,
    private readonly game: GameApiService,
  ) {}

  async findById(id: string): Promise<{ data: PlateAuctionDoc }> {
    const row = await this.auctionRepo.findById(id.trim());
    return { data: this.toDoc(row) };
  }

  async findAll(limit = 10, page = 0): Promise<PlateAuctionFindAllResType> {
    const result = await this.auctionRepo.findAll(limit, page);
    return {
      data: result.data.map((row) => this.toDoc(row)),
      total: result.total,
      page,
      limit,
    };
  }

  async create(dto: CreatePlateAuctionDto) {
    await this.assertAuctionEligiblePlate(dto.plateAssetId);

    const season = dto.seasonId
      ? (await this.seasonService.findBySeasonId(dto.seasonId)).data
      : await this.seasonService.requireActiveSeason();

    const startsAt = dto.startsAt ?? new Date();
    const durationHours =
      dto.durationHours ?? PLATE_AUCTION_DEFAULTS.durationHours;
    const endsAt = new Date(
      startsAt.getTime() + durationHours * 60 * 60 * 1000,
    );

    const created = await this.auctionRepo
      .create({
        ...dto,
        seasonId: season.seasonId,
        startsAt,
        endsAt,
      })
      .catch((error: unknown) => this.rethrowDuplicateAuction(error));

    await this.invalidateAuctionCaches(String(created._id));
    return {
      message: 'Plate auction created successfully',
      data: this.toDoc(created.toObject()),
    };
  }

  async updateById(id: string, dto: UpdatePlateAuctionDto) {
    const current = await this.auctionRepo.findById(id.trim());
    if (current.status !== PlateAuctionStatus.SCHEDULED) {
      throw new BadRequestException('Only scheduled auctions can be updated!');
    }
    if (current.bidCount > 0) {
      throw new BadRequestException(
        'Cannot update auction with existing bids!',
      );
    }

    const payload = removeUndefined(dto);
    if (payload.plateAssetId !== undefined) {
      await this.assertAuctionEligiblePlate(payload.plateAssetId);
    }

    const startsAt = payload.startsAt
      ? new Date(payload.startsAt)
      : new Date(current.startsAt);
    // Keep the auction's current length unless a new duration is sent.
    const durationMs =
      payload.durationHours !== undefined
        ? payload.durationHours * 60 * 60 * 1000
        : new Date(current.endsAt).getTime() -
          new Date(current.startsAt).getTime();
    const endsAt = new Date(startsAt.getTime() + durationMs);

    const update: Record<string, unknown> = {
      ...payload,
      startsAt,
      endsAt,
    };

    if (payload.seasonId !== undefined) {
      await this.seasonService.findBySeasonId(payload.seasonId);
      update.seasonId = payload.seasonId;
    }

    const updated = await this.auctionRepo
      .updateScheduled(id.trim(), update)
      .catch((error: unknown) => this.rethrowDuplicateAuction(error));
    if (!updated) {
      throw new BadRequestException('Auction could not be updated!');
    }

    await this.invalidateAuctionCaches(id.trim());
    return { message: 'Plate auction updated successfully' };
  }

  async deleteById(id: string) {
    const deleted = await this.auctionRepo.deleteIfNoBids(id.trim());
    if (!deleted) {
      throw new BadRequestException(
        'Only scheduled, closed, or cancelled auctions without bids can be deleted!',
      );
    }
    await this.invalidateAuctionCaches(id.trim());
    return { message: 'Plate auction deleted successfully' };
  }

  async open(id: string) {
    const updated = await this.auctionRepo.markLive(id.trim());
    if (!updated) {
      throw new BadRequestException('Only scheduled auctions can be opened!');
    }
    await this.invalidateAuctionCaches(id.trim());
    return {
      message: 'Plate auction opened successfully',
      data: this.toDoc(updated),
    };
  }

  /**
   * Close early / cancel go through DriftGame (`plate-auction/admin/:id/...`),
   * which grants the lease and refunds escrow through the game ledger under
   * its auction lock (MF1: no admin ledger writes). The caller's token is
   * forwarded, so the game checks the role (Admin, Live Ops).
   */
  async close(id: string, authorization: string | undefined) {
    const auctionId = id.trim();
    await this.game.post(
      `/plate-auction/admin/${auctionId}/close`,
      authorization,
    );
    const row = await this.auctionRepo.findById(auctionId);
    return {
      message: 'Plate auction closed successfully',
      data: this.toDoc(row),
    };
  }

  async cancel(id: string, authorization: string | undefined) {
    const auctionId = id.trim();
    await this.game.post(
      `/plate-auction/admin/${auctionId}/cancel`,
      authorization,
    );
    const row = await this.auctionRepo.findById(auctionId);
    return {
      message: 'Plate auction cancelled successfully',
      data: this.toDoc(row),
    };
  }

  async seedDemoPlate() {
    const result = await this.assetDataService.seedDemoAuctionPlate();
    return {
      message:
        result.mongoId && result.assetId
          ? 'Demo plate ready in assetData'
          : 'Demo plate seeded successfully',
      data: result,
    };
  }

  /** The partial unique index allows one scheduled/live auction per plate+season. */
  private rethrowDuplicateAuction(error: unknown): never {
    if (
      typeof error === 'object' &&
      error !== null &&
      (error as { code?: number }).code === 11000
    ) {
      throw new BadRequestException(
        'This plate already has a scheduled or live auction in this season!',
      );
    }
    throw error;
  }

  private async assertAuctionEligiblePlate(
    plateAssetId: number,
  ): Promise<void> {
    const doc = await this.assetDataService.findByTypeAndAssetId(
      AssetType.NUMBER_PLATE_NUMBER,
      plateAssetId,
    );

    if (!doc) {
      throw new BadRequestException(
        `Plate catalog entry ${plateAssetId} not found!`,
      );
    }

    if (!doc.isActive) {
      throw new BadRequestException(
        `Plate ${plateAssetId} is inactive! Activate it in Asset Data first.`,
      );
    }

    const distribution = doc.metaData?.plateDistribution;
    const allowed = [
      PlateDistribution.AUCTION,
      PlateDistribution.AUCTION_OR_DROP,
    ];

    if (distribution && !allowed.includes(distribution)) {
      throw new BadRequestException(
        `Plate ${plateAssetId} is not auction-eligible!`,
      );
    }

    if (
      doc.metaData?.plateOwnershipModel &&
      doc.metaData.plateOwnershipModel !== PlateOwnershipModel.SEASONAL_LEASE
    ) {
      throw new BadRequestException(
        `Plate ${plateAssetId} must use seasonal lease ownership!`,
      );
    }
  }

  private toDoc(row: MongoEntity<PlateAuction>): PlateAuctionDoc {
    return {
      id: String(row._id),
      plateAssetId: row.plateAssetId,
      seasonId: row.seasonId,
      status: row.status,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      reservePrice: row.reservePrice,
      minBid: row.minBid,
      bidIncrement: row.bidIncrement,
      currentHighestBid: row.currentHighestBid,
      currentHighestBidderId: row.currentHighestBidderId
        ? String(row.currentHighestBidderId)
        : null,
      bidCount: row.bidCount,
      reserveMet: row.reserveMet,
      winnerUserId: row.winnerUserId ? String(row.winnerUserId) : null,
      finalPrice: row.finalPrice ?? null,
      closeReason: row.closeReason ?? null,
      closeAttempts: row.closeAttempts ?? 0,
      lastCloseError: row.lastCloseError ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private async invalidateAuctionCaches(auctionId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(PLATE_AUCTION_CACHE_KEYS.activeList),
      this.redisService.del(PLATE_AUCTION_CACHE_KEYS.byId(auctionId)),
    ]);
  }
}
