import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import {
  WalletCurrency,
  WalletService,
  WalletSource,
} from '../wallet/wallet.service';
import {
  PlateLeaseService,
  PlateLeaseSource,
} from '../plate-lease/plate-lease.service';
import { SeasonService } from '../season/season.service';
import { RedisService } from '../redis/redis.service';
import { AssetDataService } from '../assetData/assetData.service';
import {
  AssetType,
  PlateDistribution,
  PlateOwnershipModel,
} from '../assetData/schemas/assetData.schema';
import { assetRefKey } from '../assetData/assetData.service';
import {
  PlateAuctionCloseReason,
  PlateAuctionStatus,
  PlateAuctionSummary,
  PlateBidStatus,
  PlaceBidResult,
} from './types/plate-auction.type';
import {
  CreatePlateAuctionDto,
  PlacePlateBidDto,
} from './dto/plate-auction.dto';
import {
  PLATE_AUCTION_CACHE_KEYS,
  PLATE_AUCTION_DEFAULTS,
} from './constants/plate-auction.constants';
import { MongoEntity } from '@/types/common.type';
import { PlateAuction } from './schemas/plate-auction.schema';
import { PlateBid, PlateBidDocument } from './schemas/plate-bid.schema';
import { SocketService } from '../socket/socket.service';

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
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
  ) {}

  /**
   * Creates a scheduled or live plate auction for an eligible plate + season.
   * Computes endsAt from duration defaults, caches invalidate, and emits
   * opened when the auction starts already live.
   */
  async createAuction(
    dto: CreatePlateAuctionDto,
  ): Promise<{ data: PlateAuctionSummary }> {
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

    if (created.status === PlateAuctionStatus.LIVE) {
      this.emitAuctionOpened(created);
    }

    return { data: this.toSummary(created) };
  }

  /**
   * Lists active auctions (live, or scheduled that should already be open).
   * Serves from Redis when present; otherwise loads from Mongo and caches.
   */
  async findActive(): Promise<{ data: PlateAuctionSummary[] }> {
    const cached = await this.redisService.get(
      PLATE_AUCTION_CACHE_KEYS.activeList,
    );
    if (cached) {
      return { data: JSON.parse(cached) };
    }

    const now = new Date();
    const rows = await this.auctionRepo.findActiveAndLive();
    const data = rows
      .filter(
        (row) =>
          row.status === PlateAuctionStatus.LIVE ||
          (row.status === PlateAuctionStatus.SCHEDULED && row.startsAt <= now),
      )
      .map((row) => this.toSummary(row));

    await this.redisService.set(PLATE_AUCTION_CACHE_KEYS.activeList, data);
    return { data };
  }

  /**
   * Returns one auction summary by id.
   * Uses Redis cache first, then Mongo, and writes back to cache.
   */
  async findById(id: string): Promise<{ data: PlateAuctionSummary }> {
    const cached = await this.redisService.get(
      PLATE_AUCTION_CACHE_KEYS.byId(id),
    );
    if (cached) {
      return { data: JSON.parse(cached) };
    }

    const row = await this.auctionRepo.findById(id);
    const data = this.toSummary(row);
    await this.redisService.set(PLATE_AUCTION_CACHE_KEYS.byId(id), data);
    return { data };
  }

  /**
   * Returns all plate bids placed by the given user.
   * Used by the player "my bids" history endpoint.
   */
  async findMyBids(userId: string): Promise<{ data: MongoEntity<PlateBid>[] }> {
    const data = await this.bidRepo.findByUserId(userId);
    return { data };
  }

  /**
   * Places a bid: validates auction/amount, refunds prior leader, escrows RG,
   * records the bid, updates leading state, and may apply anti-snipe.
   * IdempotencyKey retries return the existing bid without a second debit.
   */
  async placeBid(
    userId: string,
    auctionId: string,
    dto: PlacePlateBidDto,
  ): Promise<{ data: PlaceBidResult }> {
    if (dto.idempotencyKey) {
      const existing = await this.bidRepo.findByIdempotencyKey(
        dto.idempotencyKey,
      );

      if (existing) {
        const auction = await this.auctionRepo.findById(auctionId);
        return {
          data: {
            auctionId,
            bidId: String(existing._id),
            amount: existing.amount,
            currentHighestBid: auction.currentHighestBid,
            endsAt: auction.endsAt,
            antiSnipeApplied: false,
            walletTransactionId: existing.walletDebitTransactionId ?? '',
          },
        };
      }
    }

    const auction = await this.auctionRepo.findById(auctionId);
    this.assertAuctionOpen(auction);
    this.assertValidBidAmount(auction, dto.amount);

    if (
      auction.currentHighestBidderId &&
      String(auction.currentHighestBidderId) === userId &&
      dto.amount <= auction.currentHighestBid
    ) {
      throw new BadRequestException(
        'Bid must exceed your current leading bid!',
      );
    }

    if (
      auction.currentLeadingBidId &&
      auction.currentHighestBidderId &&
      String(auction.currentHighestBidderId) !== userId
    ) {
      await this.refundLeadingBid(auction, 'outbid');
    } else if (
      auction.currentLeadingBidId &&
      String(auction.currentHighestBidderId) === userId
    ) {
      await this.refundLeadingBid(auction, 'self_raise');
    }

    const debit = await this.walletService.applyDebit({
      userId,
      currency: WalletCurrency.RG,
      amount: dto.amount,
      source: WalletSource.AUCTION,
      referenceType: 'plate_auction',
      referenceId: auctionId,
      idempotencyKey: dto.idempotencyKey
        ? `${dto.idempotencyKey}:debit`
        : undefined,
      meta: { plateAssetId: auction.plateAssetId },
    });

    let bidDoc: PlateBidDocument;
    try {
      bidDoc = await this.bidRepo.create({
        auctionId,
        userId,
        amount: dto.amount,
        walletDebitTransactionId: debit.transactionId,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      console.error('Error creating bid:', error);
      await this.walletService.applyCredit({
        userId,
        currency: WalletCurrency.RG,
        amount: dto.amount,
        source: WalletSource.REFUND,
        referenceType: 'plate_auction',
        referenceId: auctionId,
        idempotencyKey: dto.idempotencyKey
          ? `${dto.idempotencyKey}:rollback`
          : `plate-auction:rollback:${auctionId}:${userId}:${dto.amount}`,
        meta: { reason: 'bid_record_failed' },
      });
      throw error;
    }

    const antiSnipe = this.computeAntiSnipeExtension(auction.endsAt);
    const updated = await this.auctionRepo.applyLeadingBid(auctionId, {
      amount: dto.amount,
      bidderUserId: userId,
      leadingBidId: String(bidDoc._id),
      endsAt: antiSnipe?.endsAt,
    });

    if (!updated) {
      await this.bidRepo.markRefunded(
        String(bidDoc._id),
        (
          await this.walletService.applyCredit({
            userId,
            currency: WalletCurrency.RG,
            amount: dto.amount,
            source: WalletSource.REFUND,
            referenceType: 'plate_auction',
            referenceId: auctionId,
            idempotencyKey: `plate-auction:rollback:${String(bidDoc._id)}`,
            meta: { reason: 'auction_update_failed' },
          })
        ).transactionId,
      );
      throw new BadRequestException('Auction is no longer accepting bids!');
    }

    await this.invalidateAuctionCaches(auctionId);

    this.emitBidUpdated(
      updated,
      String(bidDoc._id),
      userId,
      dto.amount,
      Boolean(antiSnipe),
    );

    if (antiSnipe) {
      this.emitTimerExtended(updated, antiSnipe.endsAt);
    }

    return {
      data: {
        auctionId,
        bidId: String(bidDoc._id),
        amount: dto.amount,
        currentHighestBid: updated.currentHighestBid,
        endsAt: updated.endsAt,
        antiSnipeApplied: Boolean(antiSnipe),
        walletTransactionId: debit.transactionId,
      },
    };
  }

  /**
   * Admin helper: flips SCHEDULED auctions whose startsAt has passed to LIVE.
   * Not called by cron — auctions go live only when admin sets them live.
   * Invalidates caches and emits opened for each newly opened auction.
   */
  async openScheduledAuctions(asOf: Date = new Date()): Promise<number> {
    const scheduled = await this.auctionRepo.findScheduledToOpen(asOf);
    let opened = 0;

    for (const row of scheduled) {
      const updated = await this.auctionRepo.markLive(String(row._id));
      if (updated) {
        opened++;
        await this.invalidateAuctionCaches(String(row._id));
        this.emitAuctionOpened(updated);
      }
    }

    return opened;
  }

  /**
   * Cron helper: finds LIVE auctions past endsAt and closes each one.
   * Returns how many auctions were processed in this tick.
   */
  async closeDueAuctions(asOf: Date = new Date()): Promise<number> {
    const due = await this.auctionRepo.findLiveToClose(asOf);
    let closed = 0;

    for (const row of due) {
      await this.closeSingleAuction(String(row._id));
      closed++;
    }

    return closed;
  }

  /**
   * Closes one LIVE auction: if reserve is met, marks bid won and grants lease;
   * otherwise refunds the leading bid. Emits ended and clears auction caches.
   */
  async closeSingleAuction(auctionId: string): Promise<void> {
    const auction = await this.auctionRepo.findById(auctionId);

    if (auction.status !== PlateAuctionStatus.LIVE) {
      return;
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
        expiresAt: season.endDate,
        source: PlateLeaseSource.AUCTION,
      });

      await this.auctionRepo.closeAuction(auctionId, {
        winnerUserId: String(auction.currentHighestBidderId),
        finalPrice: auction.currentHighestBid,
        reserveMet: true,
        closeReason: PlateAuctionCloseReason.RESERVE_MET,
      });

      this.emitAuctionEnded(auction, {
        reserveMet: true,
        winnerUserId: String(auction.currentHighestBidderId),
        finalPrice: auction.currentHighestBid,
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

      this.emitAuctionEnded(auction, {
        reserveMet: false,
        winnerUserId: null,
        finalPrice: null,
        closeReason: PlateAuctionCloseReason.RESERVE_NOT_MET,
      });
    }

    await this.invalidateAuctionCaches(auctionId);
  }

  /**
   * Credits RG back for the current leading ACTIVE bid and marks it outbid
   * or refunded (reserve_not_met). Safe no-op if there is no active leader.
   */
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

    if (reason === 'reserve_not_met') {
      await this.bidRepo.markRefunded(String(bid._id), refund.transactionId);
    } else {
      await this.bidRepo.markOutbid(String(bid._id), refund.transactionId);
    }
  }

  /**
   * Ensures the auction is LIVE and currently inside [startsAt, endsAt).
   * Throws BadRequest when bidding is not allowed.
   */
  private assertAuctionOpen(auction: MongoEntity<PlateAuction>): void {
    if (auction.status !== PlateAuctionStatus.LIVE) {
      throw new BadRequestException('Auction is not live!');
    }

    const now = new Date();
    if (auction.startsAt > now || auction.endsAt <= now) {
      throw new BadRequestException('Auction is not accepting bids!');
    }
  }

  /**
   * Validates bid amount is a whole number and meets minBid / increment rules
   * relative to the current highest bid.
   */
  private assertValidBidAmount(
    auction: MongoEntity<PlateAuction>,
    amount: number,
  ): void {
    if (!Number.isInteger(amount)) {
      throw new BadRequestException('Bid amount must be a whole number!');
    }

    const minimum =
      auction.currentHighestBid > 0
        ? auction.currentHighestBid + auction.bidIncrement
        : auction.minBid;

    if (amount < minimum) {
      throw new BadRequestException(`Bid must be at least ${minimum} RG!`);
    }
  }

  /**
   * If the bid lands inside the anti-snipe window, returns a new endsAt
   * extended by the configured extension; otherwise returns null.
   */
  private computeAntiSnipeExtension(endsAt: Date): { endsAt: Date } | null {
    const now = Date.now();
    const endMs = new Date(endsAt).getTime();

    if (endMs - now > PLATE_AUCTION_DEFAULTS.antiSnipeWindowMs) {
      return null;
    }

    return {
      endsAt: new Date(endMs + PLATE_AUCTION_DEFAULTS.antiSnipeExtensionMs),
    };
  }

  /**
   * Confirms the plate exists in catalog and is auction-eligible with
   * seasonal-lease ownership before an auction may be created for it.
   */
  private async assertAuctionEligiblePlate(
    plateAssetId: number,
  ): Promise<void> {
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

  /**
   * Maps a PlateAuction Mongo document into the API-facing summary DTO,
   * stringifying ObjectId fields for clients.
   */
  private toSummary(row: MongoEntity<PlateAuction>): PlateAuctionSummary {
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
    };
  }

  /**
   * Drops Redis entries for the active auction list and this auction id
   * so subsequent reads load fresh Mongo state.
   */
  private async invalidateAuctionCaches(auctionId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(PLATE_AUCTION_CACHE_KEYS.activeList),
      this.redisService.del(PLATE_AUCTION_CACHE_KEYS.byId(auctionId)),
    ]);
  }

  /**
   * Broadcasts a live bid-updated socket event to auction subscribers
   * with the new high bid, count, and current endsAt.
   */
  private emitBidUpdated(
    auction: MongoEntity<PlateAuction>,
    bidId: string,
    bidderUserId: string,
    amount: number,
    antiSnipeApplied: boolean,
  ): void {
    this.socketService.emitPlateAuctionBidUpdated({
      auctionId: String(auction._id),
      plateAssetId: auction.plateAssetId,
      bidId,
      amount,
      bidderUserId,
      currentHighestBid: auction.currentHighestBid,
      bidCount: auction.bidCount,
      endsAt: new Date(auction.endsAt).toISOString(),
      antiSnipeApplied,
    });
  }

  /**
   * Broadcasts timer-extended when anti-snipe pushes endsAt later,
   * including how many ms were added.
   */
  private emitTimerExtended(
    auction: MongoEntity<PlateAuction>,
    endsAt: Date,
  ): void {
    this.socketService.emitPlateAuctionTimerExtended({
      auctionId: String(auction._id),
      plateAssetId: auction.plateAssetId,
      endsAt: endsAt.toISOString(),
      extendedByMs: PLATE_AUCTION_DEFAULTS.antiSnipeExtensionMs,
    });
  }

  /**
   * Broadcasts auction-opened with schedule and pricing so clients can
   * refresh the live auction feed when a scheduled lot goes live.
   */
  private emitAuctionOpened(auction: MongoEntity<PlateAuction>): void {
    this.socketService.emitPlateAuctionOpened({
      auctionId: String(auction._id),
      plateAssetId: auction.plateAssetId,
      seasonId: auction.seasonId,
      startsAt: new Date(auction.startsAt).toISOString(),
      endsAt: new Date(auction.endsAt).toISOString(),
      reservePrice: auction.reservePrice,
      minBid: auction.minBid,
      bidIncrement: auction.bidIncrement,
    });
  }

  /**
   * Broadcasts auction-ended with reserve/winner/final price so subscribed
   * clients can show the close outcome without another REST poll.
   */
  private emitAuctionEnded(
    auction: MongoEntity<PlateAuction>,
    result: {
      reserveMet: boolean;
      winnerUserId: string | null;
      finalPrice: number | null;
      closeReason: PlateAuctionCloseReason;
    },
  ): void {
    this.socketService.emitPlateAuctionEnded({
      auctionId: String(auction._id),
      plateAssetId: auction.plateAssetId,
      reserveMet: result.reserveMet,
      winnerUserId: result.winnerUserId,
      finalPrice: result.finalPrice,
      closeReason: result.closeReason,
    });
  }
}
