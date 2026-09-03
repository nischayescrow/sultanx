import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity } from '@/types/common.type';
import { AssetDataService } from '../asset-data/asset-data.service';
import {
  AssetType,
  PlateDistribution,
  PlateOwnershipModel,
} from '../asset-data/schemas/assetData.schema';
import { PlateLeaseService, PlateLeaseSource } from '../plate-lease/plate-lease.service';
import { RedisService } from '../redis/redis.service';
import { SeasonService } from '../season/season.service';
import {
  WalletCurrency,
  WalletService,
  WalletSource,
} from '../wallet/wallet.service';
import {
  CreatePlateAuctionDto,
  UpdatePlateAuctionDto,
} from './dto/plate-auction.dto';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { PlateAuction } from './schemas/plate-auction.schema';
import {
  PLATE_AUCTION_CACHE_KEYS,
  PLATE_AUCTION_DEFAULTS,
} from './constants/plate-auction.constants';
import {
  PlateAuctionCloseReason,
  PlateAuctionDoc,
  PlateAuctionFindAllResType,
  PlateAuctionStatus,
  PlateBidStatus,
} from './types/plate-auction.type';

@Injectable()
export class PlateAuctionService {
  constructor(
    private readonly auctionRepo: PlateAuctionRepository,
    private readonly bidRepo: PlateBidRepository,
    @Inject(forwardRef(() => WalletService))
    private readonly walletService: WalletService,
    @Inject(forwardRef(() => PlateLeaseService))
    private readonly plateLeaseService: PlateLeaseService,
    private readonly seasonService: SeasonService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    private readonly redisService: RedisService,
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

    const created = await this.auctionRepo.create({
      ...dto,
      seasonId: season.seasonId,
      startsAt,
      endsAt,
    });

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
      throw new BadRequestException('Cannot update auction with existing bids!');
    }

    const payload = removeUndefined(dto);
    if (payload.plateAssetId !== undefined) {
      await this.assertAuctionEligiblePlate(payload.plateAssetId);
    }

    const startsAt = payload.startsAt
      ? new Date(payload.startsAt)
      : new Date(current.startsAt);
    const durationHours =
      payload.durationHours ?? PLATE_AUCTION_DEFAULTS.durationHours;
    const endsAt = new Date(
      startsAt.getTime() + durationHours * 60 * 60 * 1000,
    );

    const update: Record<string, unknown> = {
      ...payload,
      startsAt,
      endsAt,
    };

    if (payload.seasonId !== undefined) {
      await this.seasonService.findBySeasonId(payload.seasonId);
      update.seasonId = payload.seasonId;
    }

    const updated = await this.auctionRepo.updateScheduled(id.trim(), update);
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

  async close(id: string) {
    await this.closeSingleAuction(id.trim());
    const row = await this.auctionRepo.findById(id.trim());
    return {
      message: 'Plate auction closed successfully',
      data: this.toDoc(row),
    };
  }

  async cancel(id: string) {
    const auction = await this.auctionRepo.findById(id.trim());

    if (
      auction.status !== PlateAuctionStatus.SCHEDULED &&
      auction.status !== PlateAuctionStatus.LIVE
    ) {
      throw new BadRequestException('Auction cannot be cancelled!');
    }

    if (auction.currentLeadingBidId) {
      await this.refundLeadingBid(auction, 'cancelled');
    }

    const updated = await this.auctionRepo.cancelAuction(id.trim());
    if (!updated) {
      throw new BadRequestException('Auction could not be cancelled!');
    }

    await this.invalidateAuctionCaches(id.trim());
    return {
      message: 'Plate auction cancelled successfully',
      data: this.toDoc(updated),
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

  private async closeSingleAuction(auctionId: string): Promise<void> {
    const auction = await this.auctionRepo.findById(auctionId);

    if (auction.status !== PlateAuctionStatus.LIVE) {
      throw new BadRequestException('Only live auctions can be closed!');
    }

    const reserveMet =
      auction.currentHighestBid >= auction.reservePrice &&
      auction.currentLeadingBidId != null;

    if (reserveMet) {
      await this.bidRepo.markWon(String(auction.currentLeadingBidId));

      const season = (await this.seasonService.findBySeasonId(auction.seasonId))
        .data;

      await this.plateLeaseService.grantLease({
        userId: String(auction.currentHighestBidderId),
        plateAssetId: auction.plateAssetId,
        seasonId: auction.seasonId,
        expiresAt: new Date(season.endDate),
        source: PlateLeaseSource.AUCTION,
      });

      await this.auctionRepo.closeAuction(auctionId, {
        winnerUserId: String(auction.currentHighestBidderId),
        finalPrice: auction.currentHighestBid,
        reserveMet: true,
        closeReason: PlateAuctionCloseReason.RESERVE_MET,
      });
    } else {
      if (auction.currentLeadingBidId) {
        await this.refundLeadingBid(auction, 'reserve_not_met');
      }

      await this.auctionRepo.closeAuction(auctionId, {
        winnerUserId: null,
        finalPrice: null,
        reserveMet: false,
        closeReason: PlateAuctionCloseReason.RESERVE_NOT_MET,
      });
    }

    await this.invalidateAuctionCaches(auctionId);
  }

  private async refundLeadingBid(
    auction: MongoEntity<PlateAuction>,
    reason: string,
  ): Promise<void> {
    if (!auction.currentLeadingBidId) {
      return;
    }

    const bid = await this.bidRepo.findById(
      String(auction.currentLeadingBidId),
    );
    if (!bid || bid.status !== PlateBidStatus.ACTIVE) {
      return;
    }

    const refund = await this.walletService.applyCredit({
      userId: String(bid.userId),
      currency: WalletCurrency.RG,
      amount: bid.amount,
      source: WalletSource.REFUND,
      referenceType: 'plate_auction',
      referenceId: String(auction._id),
      idempotencyKey: `plate-auction:refund:${String(bid._id)}`,
      meta: { reason, bidId: String(bid._id) },
    });

    if (reason === 'reserve_not_met' || reason === 'cancelled') {
      await this.bidRepo.markRefunded(String(bid._id), refund.transactionId);
    } else {
      await this.bidRepo.markOutbid(String(bid._id), refund.transactionId);
    }
  }

  private async assertAuctionEligiblePlate(plateAssetId: number): Promise<void> {
    const doc = await this.assetDataService.findByTypeAndAssetId(
      AssetType.NUMBER_PLATE_NUMBER,
      plateAssetId,
    );

    if (!doc) {
      throw new BadRequestException(
        `Plate catalog entry ${plateAssetId} not found!`,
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
