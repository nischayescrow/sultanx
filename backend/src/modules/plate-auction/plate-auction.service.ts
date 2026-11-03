import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import {
  WalletCurrency,
  WalletService,
  WalletSource,
} from '../wallet/wallet.service';
import { WalletApplyResult } from '../wallet/types/wallet.type';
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
  PLATE_AUCTION_LOCK,
  PLATE_AUCTION_WALLET_KEYS,
} from './constants/plate-auction.constants';
import { MongoEntity } from '@/types/common.type';
import { PlateAuction } from './schemas/plate-auction.schema';
import { PlateBid, PlateBidDocument } from './schemas/plate-bid.schema';
import { SocketService } from '../socket/socket.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';

@Injectable()
export class PlateAuctionService {
  private readonly logger = new Logger(PlateAuctionService.name);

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
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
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
   * Lists LIVE auctions only (the ones that accept bids). Scheduled lots are
   * flipped to LIVE by the lifecycle cron once startsAt passes.
   * Serves from Redis when present; otherwise loads from Mongo and caches.
   */
  async findActive(): Promise<{ data: PlateAuctionSummary[] }> {
    const cached = await this.redisService.get(
      PLATE_AUCTION_CACHE_KEYS.activeList,
    );

    if (cached) {
      return { data: JSON.parse(cached) as PlateAuctionSummary[] };
    }

    const rows = await this.auctionRepo.findLive();
    const data = rows.map((row) => this.toSummary(row));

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
      return { data: JSON.parse(cached) as PlateAuctionSummary };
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
   * Places a bid under a per-auction lock. Order matters so RG never moves
   * for a bid that does not end up leading:
   *   reserve PENDING bid (idempotency) → debit bidder → mark ACTIVE →
   *   compare-and-swap leader → refund the replaced leader.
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
        return this.replayBid(existing, userId, auctionId);
      }
    }

    const locked = await this.withAuctionLock(
      auctionId,
      PLATE_AUCTION_LOCK.bidWaitMs,
      () => this.placeBidLocked(userId, auctionId, dto),
    );

    if (!locked.acquired) {
      throw new ConflictException(
        'Auction is busy processing another bid, please retry!',
      );
    }

    return locked.value;
  }

  private async placeBidLocked(
    userId: string,
    auctionId: string,
    dto: PlacePlateBidDto,
  ): Promise<{ data: PlaceBidResult }> {
    // A duplicate submit may have waited on the lock while the first one
    // finished; replay it before validating against the auction it changed.
    if (dto.idempotencyKey) {
      const existing = await this.bidRepo.findByIdempotencyKey(
        dto.idempotencyKey,
      );

      if (existing) {
        return this.replayBid(existing, userId, auctionId);
      }
    }

    const auction = await this.auctionRepo.findById(auctionId);
    this.assertAuctionOpen(auction);
    this.assertValidBidAmount(auction, dto.amount);

    const isSelfRaise =
      auction.currentHighestBidderId != null &&
      String(auction.currentHighestBidderId) === userId;

    if (isSelfRaise && dto.amount <= auction.currentHighestBid) {
      throw new BadRequestException(
        'Bid must exceed your current leading bid!',
      );
    }

    const previousBid = auction.currentLeadingBidId
      ? await this.bidRepo.findById(String(auction.currentLeadingBidId))
      : null;

    // 1. Reserve the bid. A duplicate idempotencyKey fails here, before RG moves.
    let bidDoc: PlateBidDocument;
    try {
      bidDoc = await this.bidRepo.createPending({
        auctionId,
        userId,
        amount: dto.amount,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      if (dto.idempotencyKey && this.isDuplicateKeyError(error)) {
        const existing = await this.bidRepo.findByIdempotencyKey(
          dto.idempotencyKey,
        );

        if (existing) {
          return this.replayBid(existing, userId, auctionId);
        }
      }

      throw error;
    }

    const bidId = String(bidDoc._id);

    // 2. Escrow the full bid. If this fails nothing else has changed.
    let debit: WalletApplyResult;
    try {
      debit = await this.walletService.applyDebit({
        userId,
        currency: WalletCurrency.RG,
        amount: dto.amount,
        source: WalletSource.AUCTION,
        referenceType: 'plate_auction',
        referenceId: auctionId,
        idempotencyKey: PLATE_AUCTION_WALLET_KEYS.debit(bidId),
        meta: { plateAssetId: auction.plateAssetId, bidId },
      });
    } catch (error) {
      await this.bidRepo.deletePending(bidId);
      throw error;
    }

    await this.bidRepo.markActive(bidId, debit.transactionId);

    // 3. Take the lead only if nobody changed it since we validated.
    const antiSnipe = this.computeAntiSnipeExtension(auction.endsAt);
    const updated = await this.auctionRepo.applyLeadingBid(auctionId, {
      amount: dto.amount,
      bidderUserId: userId,
      leadingBidId: bidId,
      endsAt: antiSnipe?.endsAt,
      expectedLeadingBidId: auction.currentLeadingBidId ?? null,
    });

    if (!updated) {
      await this.refundBid(
        bidDoc,
        auctionId,
        'auction_update_failed',
        PlateBidStatus.REFUNDED,
      );
      throw new BadRequestException('Auction is no longer accepting bids!');
    }

    // 4. Release the replaced leader's escrow. A failure here is retried by
    //    the close sweep, so the new bidder's successful bid is not failed.
    if (previousBid && previousBid.status === PlateBidStatus.ACTIVE) {
      try {
        await this.refundBid(
          previousBid,
          auctionId,
          isSelfRaise ? 'self_raise' : 'outbid',
          PlateBidStatus.OUTBID,
        );
      } catch (error) {
        this.logger.error(
          `Refund of replaced bid ${String(previousBid._id)} failed; close sweep will retry`,
          error instanceof Error ? error.stack : String(error),
        );
      }
      if (!isSelfRaise) {
        // NT-017 push + the refund's Inbox receipt (M07); never blocks the bid.
        void this.notif.auctionOutbid({
          userId: String(previousBid.userId),
          auctionId,
          refundedBidId: String(previousBid._id),
          newBidId: bidId,
          plateAssetId: auction.plateAssetId,
          currentBid: dto.amount,
          endsAt: new Date(updated.endsAt),
        });
      }
    }

    await this.invalidateAuctionCaches(auctionId);

    this.emitBidUpdated(updated, bidId, userId, dto.amount, Boolean(antiSnipe));

    if (antiSnipe) {
      this.emitTimerExtended(updated, antiSnipe.endsAt);
    }

    return {
      data: {
        auctionId,
        bidId,
        amount: dto.amount,
        currentHighestBid: updated.currentHighestBid,
        endsAt: updated.endsAt,
        antiSnipeApplied: Boolean(antiSnipe),
        walletTransactionId: debit.transactionId,
      },
    };
  }

  /**
   * Answers a retried submit from the stored bid. Keys are scoped to the
   * user + auction that created them; an in-flight reservation is a 409.
   */
  private async replayBid(
    existing: MongoEntity<PlateBid>,
    userId: string,
    auctionId: string,
  ): Promise<{ data: PlaceBidResult }> {
    if (
      String(existing.userId) !== userId ||
      String(existing.auctionId) !== auctionId
    ) {
      throw new ConflictException('Idempotency key already used!');
    }

    if (existing.status === PlateBidStatus.PENDING) {
      throw new ConflictException('Bid is still being processed!');
    }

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

  /**
   * Cron helper: flips SCHEDULED auctions whose startsAt has passed to LIVE.
   * markLive is conditional, so only one instance opens (and emits) each lot.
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
   * Cron helper: closes LIVE auctions past endsAt. Each auction is isolated —
   * a failure is recorded on that auction and the loop continues. After
   * maxCloseAttempts failures the auction is skipped until an admin fixes it.
   * Returns how many auctions were closed in this tick.
   */
  async closeDueAuctions(asOf: Date = new Date()): Promise<number> {
    const due = await this.auctionRepo.findLiveToClose(asOf);
    let closed = 0;

    for (const row of due) {
      const auctionId = String(row._id);

      try {
        if (await this.closeSingleAuction(auctionId)) {
          closed++;
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const failed = await this.auctionRepo
          .recordCloseFailure(auctionId, message)
          .catch(() => null);
        const attempts = failed?.closeAttempts ?? 0;

        this.logger.error(
          `Plate auction ${auctionId} close failed (attempt ${attempts}/${PLATE_AUCTION_DEFAULTS.maxCloseAttempts}): ${message}`,
        );

        if (attempts >= PLATE_AUCTION_DEFAULTS.maxCloseAttempts) {
          this.logger.error(
            `Plate auction ${auctionId} needs admin attention: close retries exhausted`,
          );
        }
      }
    }

    return closed;
  }

  /**
   * Closes one LIVE, ended auction under the auction lock (skips if another
   * instance or an in-flight bid holds it). Every step is idempotent so a
   * failed close can be retried safely:
   *   grant lease → mark bid won → refund every other escrowed bid → close.
   * Returns true when this call closed the auction.
   */
  async closeSingleAuction(auctionId: string): Promise<boolean> {
    const locked = await this.withAuctionLock(auctionId, 0, () =>
      this.closeSingleAuctionLocked(auctionId),
    );

    return locked.acquired && locked.value;
  }

  private async closeSingleAuctionLocked(
    auctionId: string,
    opts: { early?: boolean } = {},
  ): Promise<boolean> {
    const auction = await this.auctionRepo.findById(auctionId);

    // Anti-snipe may have pushed endsAt after the cron query ran. An admin
    // close (opts.early) ends a live auction now.
    if (
      auction.status !== PlateAuctionStatus.LIVE ||
      (!opts.early && new Date(auction.endsAt) > new Date())
    ) {
      return false;
    }

    const reserveMet =
      auction.currentHighestBid >= auction.reservePrice &&
      auction.currentLeadingBidId != null;

    const winningBidId = reserveMet
      ? String(auction.currentLeadingBidId)
      : null;
    const winnerUserId = reserveMet
      ? String(auction.currentHighestBidderId)
      : null;
    let leaseEnd: Date | null = null;

    if (winningBidId && winnerUserId) {
      const winningBid = await this.bidRepo.findById(winningBidId);

      if (
        !winningBid ||
        (winningBid.status !== PlateBidStatus.ACTIVE &&
          winningBid.status !== PlateBidStatus.WON)
      ) {
        throw new Error(
          `Leading bid ${winningBidId} is ${winningBid?.status ?? 'missing'}`,
        );
      }

      const season = (await this.seasonService.findBySeasonId(auction.seasonId))
        .data;
      leaseEnd = season.endDate;

      // Re-granting to the same winner is a no-op, so retries are safe.
      await this.plateLeaseService.grantLease({
        userId: winnerUserId,
        plateAssetId: auction.plateAssetId,
        seasonId: auction.seasonId,
        expiresAt: season.endDate,
        source: PlateLeaseSource.AUCTION,
      });

      await this.bidRepo.markWon(winningBidId);
    }

    const refunded = await this.refundUnresolvedBids(
      auctionId,
      winningBidId,
      reserveMet ? 'auction_closed' : 'reserve_not_met',
    );

    const closeReason = reserveMet
      ? PlateAuctionCloseReason.RESERVE_MET
      : PlateAuctionCloseReason.RESERVE_NOT_MET;
    const finalPrice = reserveMet ? auction.currentHighestBid : null;

    const closed = await this.auctionRepo.closeAuction(auctionId, {
      winnerUserId,
      finalPrice,
      reserveMet,
      closeReason,
    });

    if (!closed) {
      return false;
    }

    await this.invalidateAuctionCaches(auctionId);

    this.emitAuctionEnded(auction, {
      reserveMet,
      winnerUserId,
      finalPrice,
      closeReason,
    });

    // NT-018 Won / Refund: Inbox receipts (life of the account) + pushes (M07).
    if (winnerUserId && finalPrice !== null) {
      void this.notif.auctionWon({
        userId: winnerUserId,
        auctionId,
        plateAssetId: auction.plateAssetId,
        finalBid: finalPrice,
        leaseEnd: new Date(leaseEnd ?? auction.endsAt),
      });
    }
    for (const bid of refunded) {
      void this.notif.auctionRefund({
        userId: bid.userId,
        auctionId,
        bidId: bid.bidId,
        plateAssetId: auction.plateAssetId,
        refundRg: bid.amount,
        finalBid: auction.currentHighestBid,
        cancelled: false,
      });
    }

    return true;
  }

  /**
   * Admin close (ADM-14, may be early): same steps as the timed close under
   * the auction lock, so escrow and leases move only through this service
   * and the ledger (M26 decision 1).
   */
  async adminClose(auctionId: string): Promise<MongoEntity<PlateAuction>> {
    const locked = await this.withAuctionLock(
      auctionId,
      PLATE_AUCTION_LOCK.adminWaitMs,
      async () => {
        const auction = await this.auctionRepo.findById(auctionId);
        if (auction.status !== PlateAuctionStatus.LIVE) {
          throw new BadRequestException('Only live auctions can be closed!');
        }
        return this.closeSingleAuctionLocked(auctionId, { early: true });
      },
    );
    if (!locked.acquired) {
      throw new ConflictException(
        'Auction is busy (a bid or close is in progress). Try again.',
      );
    }
    return this.auctionRepo.findById(auctionId);
  }

  /**
   * Admin cancel (ADM-14): every escrowed bid is refunded through the ledger
   * (source refund, one key per bid) and no lease is granted.
   */
  async adminCancel(auctionId: string): Promise<MongoEntity<PlateAuction>> {
    const locked = await this.withAuctionLock(
      auctionId,
      PLATE_AUCTION_LOCK.adminWaitMs,
      async () => {
        const auction = await this.auctionRepo.findById(auctionId);
        if (
          auction.status !== PlateAuctionStatus.SCHEDULED &&
          auction.status !== PlateAuctionStatus.LIVE
        ) {
          throw new BadRequestException('Auction cannot be cancelled!');
        }
        const refunded = await this.refundUnresolvedBids(
          auctionId,
          null,
          'cancelled',
        );
        const cancelled = await this.auctionRepo.cancelAuction(auctionId);
        if (!cancelled) {
          throw new BadRequestException('Auction could not be cancelled!');
        }
        for (const bid of refunded) {
          void this.notif.auctionRefund({
            userId: bid.userId,
            auctionId,
            bidId: bid.bidId,
            plateAssetId: auction.plateAssetId,
            refundRg: bid.amount,
            finalBid: auction.currentHighestBid,
            cancelled: true,
          });
        }
        this.emitAuctionEnded(auction, {
          reserveMet: false,
          winnerUserId: null,
          finalPrice: null,
          closeReason: PlateAuctionCloseReason.CANCELLED,
        });
        return cancelled;
      },
    );
    if (!locked.acquired) {
      throw new ConflictException(
        'Auction is busy (a bid or close is in progress). Try again.',
      );
    }
    await this.invalidateAuctionCaches(auctionId);
    return locked.value;
  }

  /**
   * Close sweep: returns escrow for every bid that is not the winner and is
   * still ACTIVE/PENDING (outbid refunds that failed, or bids interrupted
   * mid-flight). A PENDING bid is refunded only if its debit was recorded.
   */
  private async refundUnresolvedBids(
    auctionId: string,
    winningBidId: string | null,
    reason: string,
  ): Promise<{ bidId: string; userId: string; amount: number }[]> {
    const bids = await this.bidRepo.findUnresolvedByAuctionId(auctionId);
    const refunded: { bidId: string; userId: string; amount: number }[] = [];

    for (const bid of bids) {
      const bidId = String(bid._id);

      if (bidId === winningBidId) {
        continue;
      }

      if (bid.status === PlateBidStatus.PENDING) {
        const debit = await this.walletService.findTransactionByIdempotencyKey(
          PLATE_AUCTION_WALLET_KEYS.debit(bidId),
        );

        if (!debit) {
          await this.bidRepo.deletePending(bidId);
          continue;
        }
      }

      await this.refundBid(bid, auctionId, reason, PlateBidStatus.REFUNDED);
      refunded.push({ bidId, userId: String(bid.userId), amount: bid.amount });
    }
    return refunded;
  }

  /**
   * Credits a bid's escrowed RG back and moves it to OUTBID or REFUNDED.
   * One refund key per bid, so every refund path is idempotent together.
   */
  private async refundBid(
    bid: { _id: unknown; userId: unknown; amount: number },
    auctionId: string,
    reason: string,
    finalStatus: PlateBidStatus.OUTBID | PlateBidStatus.REFUNDED,
  ): Promise<void> {
    const bidId = String(bid._id);

    const refund = await this.walletService.applyCredit({
      userId: String(bid.userId),
      currency: WalletCurrency.RG,
      amount: bid.amount,
      source: WalletSource.REFUND,
      referenceType: 'plate_auction',
      referenceId: auctionId,
      idempotencyKey: PLATE_AUCTION_WALLET_KEYS.refund(bidId),
      meta: { reason, bidId },
    });

    if (finalStatus === PlateBidStatus.OUTBID) {
      await this.bidRepo.markOutbid(bidId, refund.transactionId);
    } else {
      await this.bidRepo.markRefunded(bidId, refund.transactionId);
    }
  }

  /**
   * Runs fn while holding the auction's Redis mutex. waitMs = 0 means
   * try once (cron); otherwise poll until the deadline (bids).
   */
  private async withAuctionLock<T>(
    auctionId: string,
    waitMs: number,
    fn: () => Promise<T>,
  ): Promise<{ acquired: true; value: T } | { acquired: false }> {
    const key = PLATE_AUCTION_LOCK.key(auctionId);
    const token = randomUUID();
    const deadline = Date.now() + waitMs;

    while (
      !(await this.redisService.tryLock(key, token, PLATE_AUCTION_LOCK.ttlMs))
    ) {
      if (Date.now() >= deadline) {
        return { acquired: false };
      }

      await new Promise((resolve) =>
        setTimeout(resolve, PLATE_AUCTION_LOCK.retryDelayMs),
      );
    }

    try {
      return { acquired: true, value: await fn() };
    } finally {
      await this.redisService.unlock(key, token).catch((error: unknown) => {
        this.logger.warn(`Failed to release ${key}: ${String(error)}`);
      });
    }
  }

  private isDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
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

  /** SET-14 data export hook (Legal Rule 2): this Captain's plate bids. */
  exportBids(userId: string): Promise<unknown[]> {
    return this.bidRepo.findForExport(userId);
  }
}
