import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Types } from 'mongoose';
import {
  PlateAuctionRepository,
  type AuctionRow,
  type NewAuction,
} from './repositories/plate-auction.repository';
import {
  PlateBidRepository,
  type BidRow,
  type EscrowRow,
} from './repositories/plate-bid.repository';
import {
  WalletCurrency,
  WalletService,
  WalletSource,
} from '../wallet/wallet.service';
import { RedisService } from '../redis/redis.service';
import { ClockService } from '../clock/clock.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { VipStatusService } from '../player-inventory/vip-status.service';
import { PlatesService } from '../plates/plates.service';
import { PlateReminderRepository } from '../plates/plate-reminder.repository';
import { PlateReminderTarget } from '../plates/schemas/plate-reminder.schema';
import { fromKey, parsePlate, type PlateIdView } from '../plates/plate-id';
import {
  PlateAuctionCloseReason,
  PlateAuctionKind,
  PlateAuctionStatus,
  PlateEscrowStatus,
  type MyBidState,
  type PlaceBidResult,
  type PlateAuctionSummary,
} from './types/plate-auction.type';
import { CreateCrownBatchDto, PlacePlateBidDto } from './dto/plate-auction.dto';
import {
  PLATE_AUCTION_DEFAULTS,
  PLATE_AUCTION_LOCK,
  PLATE_AUCTION_WALLET_KEYS,
} from './constants/plate-auction.constants';
import {
  antiSnipe,
  auctionKindOf,
  checkMax,
  gstWeekStart,
  nextMinBid,
  crownKindOf,
  standing,
  type MaxEntry,
} from './auction-rules';
import { SocketService } from '../socket/socket.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';

const HOUR = 3600_000;
/** Due Remind me rows handled per sweep. */
const REMINDER_SWEEP_LIMIT = 500;

export interface AuctionDetail extends PlateAuctionSummary {
  /** The Captain's own standing (null when they have not bid). */
  mine: {
    maxBid: number;
    escrowed: number;
    state: MyBidState;
    /** Won and the win popup already seen (`win_seen_at` set). */
    winSeen: boolean;
  } | null;
  /** VIP window open and the Captain is not a member (#17). */
  vipOnlyNow: boolean;
}

export interface MyBidRow {
  auction: PlateAuctionSummary;
  maxBid: number;
  escrowed: number;
  paid: number | null;
  refunded: number | null;
  state: MyBidState;
  /** Won and the win popup already seen (`win_seen_at` set). */
  winSeen: boolean;
}

/**
 * M20 Crown plate auctions (Number Plate Economy #10–#19, #31): RG only,
 * Max bid with the full max in escrow, the winner pays one step above the
 * second-highest max, +2 min anti-snipe, a 2 h VIP window, losing escrow
 * refunded at close, permanent ownership through the plate registry.
 * Signed-up accounts only. Every RG move goes through the game ledger
 * (WalletService, one idempotency key per debit and per refund) under the
 * per-auction Redis lock.
 */
@Injectable()
export class PlateAuctionService {
  private readonly logger = new Logger(PlateAuctionService.name);

  constructor(
    private readonly auctionRepo: PlateAuctionRepository,
    private readonly bidRepo: PlateBidRepository,
    @Inject(forwardRef(() => WalletService))
    private readonly walletService: WalletService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => PlatesService))
    private readonly plates: PlatesService,
    private readonly clock: ClockService,
    private readonly analytics: ServerAnalyticsService,
    private readonly providers: UserAuthProviderService,
    private readonly vip: VipStatusService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => NotifTriggerService))
    private readonly notif: NotifTriggerService,
    private readonly reminders: PlateReminderRepository,
  ) {}

  // ------------------------------------------------------- admin release

  /**
   * Live-ops Crown release (#12, #31). Each plate must be a Crown-list plate
   * nobody owns and with no open auction. A 2-digit number without code A
   * runs on the 2-digit rules (reserve, step and a fixed length from config,
   * at most `batch_size` per country per week); everything else on the
   * Crown rules (opening bid, step, 24–72 h).
   */
  async createBatch(
    dto: CreateCrownBatchDto,
    createdBy: string | null,
  ): Promise<{ data: PlateAuctionSummary[] }> {
    const cfg = await this.plates.platesConfig();
    const now = this.clock.now();
    const startsAt = dto.startsAt ?? now;
    const ids = dto.plates.map((p) => parsePlate(p));

    const keys = ids.map((p) => p.key);
    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException({
        code: 'DUPLICATE_PLATE',
        message: 'A plate is listed twice',
      });
    }
    const cards = await this.plates.cards(ids, null);
    const notCrown = cards
      .filter((c) => c.segment !== 'crown')
      .map((c) => c.display);
    if (notCrown.length) {
      throw new BadRequestException({
        code: 'NOT_CROWN',
        message: `Not Crown plates: ${notCrown.join(', ')}`,
      });
    }
    const owned = cards
      .filter((c) => c.status !== 'crown')
      .map((c) => c.display);
    if (owned.length) {
      throw new ConflictException({
        code: 'PLATE_OWNED',
        message: `Already owned: ${owned.join(', ')}`,
      });
    }
    const open = await this.auctionRepo.findOpenByKeys(keys);
    if (open.length) {
      throw new ConflictException({
        code: 'AUCTION_OPEN',
        message: `Already in an auction: ${open.map((a) => a.display).join(', ')}`,
      });
    }

    const crownHours =
      dto.durationHours ?? PLATE_AUCTION_DEFAULTS.durationHours;
    const kinds = ids.map((p) => auctionKindOf(p.code, p.number));
    if (dto.batchType) {
      // ADM-14 batch type: a 2-digit batch holds only #31 plates; a Headline /
      // 1-digit batch none (code A 2-digit runs on the headline rules).
      const want = dto.batchType === 'two_digit' ? 'two_digit' : 'crown';
      const off = ids.filter((_, i) => kinds[i] !== want).map((p) => p.display);
      if (off.length) {
        throw new BadRequestException({
          code: 'BATCH_TYPE_MISMATCH',
          message:
            want === 'two_digit'
              ? `Not 2-digit batch plates: ${off.join(', ')}`
              : `2-digit batch plates (schedule them as a 2-digit batch): ${off.join(', ')}`,
        });
      }
    }
    if (
      kinds.includes('crown') &&
      (crownHours < cfg.crown.min_hours || crownHours > cfg.crown.max_hours)
    ) {
      throw new BadRequestException({
        code: 'BAD_DURATION',
        message: `Crown auctions run ${cfg.crown.min_hours}–${cfg.crown.max_hours} h`,
      });
    }

    // #31: at most batch_size 2-digit plates per country per week.
    const week = gstWeekStart(startsAt);
    const weekEnd = new Date(week.getTime() + 7 * 24 * HOUR);
    const perCountry = new Map<string, number>();
    ids.forEach((p, i) => {
      if (kinds[i] === 'two_digit')
        perCountry.set(p.country, (perCountry.get(p.country) ?? 0) + 1);
    });
    for (const [country, n] of perCountry) {
      const already = await this.auctionRepo.countTwoDigitIn(
        country,
        week,
        weekEnd,
      );
      if (already + n > cfg.two_digit.batch_size) {
        throw new BadRequestException({
          code: 'TWO_DIGIT_WEEK_CAP',
          message: `${country}: at most ${cfg.two_digit.batch_size} 2-digit plates a week (${already} already)`,
        });
      }
    }

    const created: AuctionRow[] = [];
    for (let i = 0; i < ids.length; i++) {
      const p = ids[i];
      const two = kinds[i] === 'two_digit';
      const hours = two ? cfg.two_digit.hours : crownHours;
      const row: NewAuction = {
        plateKey: p.key,
        country: p.country,
        code: p.code,
        number: p.number,
        display: p.display,
        kind: two ? PlateAuctionKind.TWO_DIGIT : PlateAuctionKind.CROWN,
        batchId: dto.batchId ?? null,
        startsAt,
        endsAt: new Date(startsAt.getTime() + hours * HOUR),
        vipUntil: new Date(
          startsAt.getTime() + cfg.crown.vip_window_hours * HOUR,
        ),
        minBid: two ? cfg.two_digit.reserve : cfg.crown.min_bid,
        bidIncrement: two ? cfg.two_digit.step : cfg.crown.step,
        antiSnipeExtensionMs: cfg.crown.anti_snipe_seconds * 1000,
        createdBy,
      };
      try {
        created.push(await this.auctionRepo.create(row, now));
      } catch (error) {
        if (this.isDuplicateKeyError(error)) {
          throw new ConflictException({
            code: 'AUCTION_OPEN',
            message: `${p.display} is already in an auction`,
          });
        }
        throw error;
      }
    }
    for (const a of created) {
      if (a.status === PlateAuctionStatus.LIVE) this.emitAuctionOpened(a);
    }
    return { data: await this.summaries(created) };
  }

  // --------------------------------------------------------------- reads

  /** STO-24: live auctions, then upcoming ones (with the Captain's Remind me). */
  async findActive(userId: string): Promise<{ data: PlateAuctionSummary[] }> {
    return {
      data: await this.summaries(await this.auctionRepo.findOpen(), userId),
    };
  }

  /** STO-25 detail with the Captain's own standing. */
  async findById(id: string, userId: string): Promise<{ data: AuctionDetail }> {
    const row = await this.auctionRepo.findById(id);
    const [summary] = await this.summaries([row], userId);
    const escrow = await this.bidRepo.findEscrow(id, userId);
    const vipOnlyNow =
      row.status === PlateAuctionStatus.LIVE &&
      this.clock.now() < new Date(row.vipUntil) &&
      !(await this.vip.isActive(userId));
    return {
      data: {
        ...summary,
        mine: escrow
          ? {
              maxBid: escrow.max,
              escrowed: escrow.escrowed,
              state: this.stateOf(escrow, row, userId),
              winSeen: Boolean(escrow.winSeenAt),
            }
          : null,
        vipOnlyNow,
      },
    };
  }

  /**
   * STO-25 bid feed (Maulik §36 4a: rows as the board shows them): each row
   * is one Captain at the price they stood at, newest first. A bid that
   * leads shows the new top bid; a bid that was beaten at once shows its own
   * amount, and the leader's auto-bid (Max bid) that beat it is its own row
   * above it. A leader overtaken after auto-bidding up to their max gets that
   * row below the new leader's. A live max is never shown (only beaten
   * ones). `isMine` marks the caller's own rows (names repeat; ids of other
   * Captains are never sent).
   */
  async feed(id: string, userId: string, limit = 30) {
    await this.auctionRepo.findById(id);
    const n = Math.min(Math.max(limit, 1), 100);
    const rows = await this.bidRepo.feed(id, n);
    const names = await this.plates.displayNames(
      rows.flatMap((r) =>
        r.autoUserId ? [r.userId, r.autoUserId] : [r.userId],
      ),
    );
    const row = (
      bidId: string,
      who: Types.ObjectId,
      price: number,
      leading: boolean,
      at: Date,
    ) => ({
      bidId,
      name: names.get(String(who)) ?? '',
      price,
      leading,
      isMine: String(who) === String(userId),
      at,
    });
    const data = rows.flatMap((r) => {
      const own = row(
        String(r._id),
        r.userId,
        r.leading ? r.priceAfter : r.amount,
        r.leading,
        r.createdAt,
      );
      if (!r.autoUserId || !r.autoPrice) return [own];
      const auto = row(
        `${String(r._id)}-auto`,
        r.autoUserId,
        r.autoPrice,
        !r.leading,
        r.createdAt,
      );
      return r.leading ? [own, auto] : [auto, own];
    });
    return { data: data.slice(0, n) };
  }

  /** STO-26 My bids: Leading / Outbid / Won / Refunded. */
  async findMyBids(userId: string): Promise<{ data: MyBidRow[] }> {
    const escrows = await this.bidRepo.escrowsOf(userId, 50);
    const auctions = await this.auctionRepo.findByIds(
      escrows.map((e) => e.auctionId),
    );
    const byId = new Map(auctions.map((a) => [String(a._id), a]));
    const summaries = new Map(
      (await this.summaries(auctions)).map((s) => [s.id, s]),
    );
    const data: MyBidRow[] = [];
    for (const e of escrows) {
      const a = byId.get(String(e.auctionId));
      const s = summaries.get(String(e.auctionId));
      if (!a || !s) continue;
      data.push({
        auction: s,
        maxBid: e.max,
        escrowed: e.escrowed,
        paid: e.paid,
        refunded: e.refunded,
        state: this.stateOf(e, a, userId),
        winSeen: Boolean(e.winSeenAt),
      });
    }
    return { data };
  }

  /** STO-26 win popup seen: shown once per Captain on any device. */
  async markWinSeen(
    id: string,
    userId: string,
  ): Promise<{ data: { winSeen: boolean } }> {
    await this.auctionRepo.findById(id);
    const won = await this.bidRepo.markWinSeen(id, userId, this.clock.now());
    if (!won)
      throw new BadRequestException({
        code: 'NOT_WON',
        message: 'Only the winner marks the win as seen',
      });
    return { data: { winSeen: true } };
  }

  /**
   * STO-24 Remind me on an upcoming auction (Ashish Q15): one push when it
   * opens (`sendDueAuctionReminders`). Idempotent.
   */
  async remind(
    id: string,
    userId: string,
  ): Promise<{ data: { reminded: boolean } }> {
    const a = await this.auctionRepo.findById(id);
    if (a.status !== PlateAuctionStatus.SCHEDULED)
      throw new BadRequestException({
        code: 'NOT_UPCOMING',
        message: 'Only upcoming auctions take a reminder',
      });
    const created = await this.reminders.set(
      userId,
      PlateReminderTarget.AUCTION,
      id,
      a.startsAt,
    );
    if (created) this.reminderEvent(userId, id, 'set');
    return { data: { reminded: true } };
  }

  /** Clears the Captain's Remind me on an auction; idempotent. */
  async unremind(
    id: string,
    userId: string,
  ): Promise<{ data: { reminded: boolean } }> {
    if (await this.reminders.clear(userId, PlateReminderTarget.AUCTION, id))
      this.reminderEvent(userId, id, 'clear');
    return { data: { reminded: false } };
  }

  /** EV-031 `reminder_set` (Analytics), only when the state changed. */
  private reminderEvent(
    userId: string,
    auctionId: string,
    action: 'set' | 'clear',
  ): void {
    this.analytics.emit({
      name: 'reminder_set',
      userId,
      params: { target: 'auction', target_id: auctionId, action },
    });
  }

  /**
   * The auction reminder sweep (runs after the open step every minute): a
   * due reminder is claimed once (sentAt) and pushed when its auction is
   * live. A scheduled auction not opened yet waits for the next tick (or its
   * new start); a closed or cancelled one is claimed without a push.
   */
  async sendDueAuctionReminders(
    asOf: Date = this.clock.now(),
  ): Promise<number> {
    const due = await this.reminders.due(
      PlateReminderTarget.AUCTION,
      asOf,
      REMINDER_SWEEP_LIMIT,
    );
    if (due.length === 0) return 0;
    const ids = [...new Set(due.map((r) => String(r.targetId)))];
    const auctions = new Map(
      (
        await this.auctionRepo.findByIds(ids.map((i) => new Types.ObjectId(i)))
      ).map((a) => [String(a._id), a]),
    );
    let sent = 0;
    for (const r of due) {
      const a = auctions.get(String(r.targetId));
      if (a?.status === PlateAuctionStatus.SCHEDULED) {
        if (a.startsAt > asOf)
          await this.reminders.reschedule(r._id, a.startsAt);
        continue;
      }
      if (!(await this.reminders.claim(r._id, asOf))) continue;
      if (a?.status !== PlateAuctionStatus.LIVE) continue;
      await this.notif.crownAuctionReminder({
        userId: String(r.userId),
        auctionId: String(a._id),
        plate: a.display,
        hours: Math.round((a.endsAt.getTime() - a.startsAt.getTime()) / HOUR),
        startRg: a.minBid,
        endsAt: a.endsAt,
      });
      sent++;
    }
    return sent;
  }

  // ---------------------------------------------------------------- bids

  /**
   * Sets the Captain's max (#14). Under the auction lock: validate →
   * reserve a PENDING bid (idempotency) → debit only the RG not yet in
   * escrow → write the escrow → write the standing → mark ACTIVE. An
   * idempotencyKey retry returns the stored result without a second debit.
   */
  async placeBid(
    userId: string,
    auctionId: string,
    dto: PlacePlateBidDto,
  ): Promise<{ data: PlaceBidResult }> {
    const existing = await this.bidRepo.findByIdempotencyKey(
      dto.idempotencyKey,
    );
    if (existing) return this.replayBid(existing, userId, auctionId);

    if (!(await this.signedUp(userId))) {
      throw new ForbiddenException({
        code: 'guest_must_link',
        message: 'Sign up to bid on Crown plates',
      });
    }

    const locked = await this.withAuctionLock(
      auctionId,
      PLATE_AUCTION_LOCK.bidWaitMs,
      () => this.placeBidLocked(userId, auctionId, dto),
    );
    if (!locked.acquired) {
      throw new ConflictException({
        code: 'AUCTION_BUSY',
        message: 'Auction is busy processing another bid, please retry!',
      });
    }
    return locked.value;
  }

  private async placeBidLocked(
    userId: string,
    auctionId: string,
    dto: PlacePlateBidDto,
  ): Promise<{ data: PlaceBidResult }> {
    const now = this.clock.now();
    const auction = await this.auctionRepo.findById(auctionId);
    this.assertAuctionOpen(auction, now);

    if (
      now < new Date(auction.vipUntil) &&
      !(await this.vip.isActive(userId))
    ) {
      throw new ForbiddenException({
        code: 'VIP_WINDOW',
        message: 'VIP members bid first. Bidding opens to all Captains soon.',
        opensAt: auction.vipUntil,
      });
    }

    const escrows = await this.bidRepo.activeEscrows(auctionId);
    const own = escrows.find((e) => String(e.userId) === userId) ?? null;
    const before = standing(
      this.entries(escrows),
      auction.minBid,
      auction.bidIncrement,
    );
    const isLeader = before.leaderId === userId;

    const rejection = checkMax({
      max: dto.amount,
      ownMax: own?.max ?? 0,
      isLeader,
      price: before.price,
      hasLeader: before.leaderId !== null,
      opening: auction.minBid,
      step: auction.bidIncrement,
    });
    if (rejection) {
      throw new BadRequestException({
        code: rejection,
        message: this.rejectionText(rejection),
        nextMinBid: nextMinBid(
          before.price,
          before.leaderId !== null,
          auction.minBid,
          auction.bidIncrement,
        ),
      });
    }

    const entries: MaxEntry[] = [
      ...this.entries(escrows).filter((e) => e.userId !== userId),
      { userId, max: dto.amount, setAt: now },
    ];
    const after = standing(entries, auction.minBid, auction.bidIncrement);
    const leading = after.leaderId === userId;
    // The other Captain's auto-bid this action set off (its own feed row):
    // the leader answering a beaten bid, or the old leader's max before
    // this bid overtook it.
    let auto: { userId: string; price: number } | null = null;
    if (!leading && after.leaderId)
      auto = { userId: after.leaderId, price: after.price };
    else if (leading && before.leaderId && before.leaderId !== userId) {
      const oldMax =
        this.entries(escrows).find((e) => e.userId === before.leaderId)?.max ??
        0;
      if (oldMax > before.price)
        auto = { userId: before.leaderId, price: oldMax };
    }

    // #31 lead cap, checked before any RG moves.
    if (auction.kind === PlateAuctionKind.TWO_DIGIT && leading && !isLeader) {
      const cfg = await this.plates.platesConfig();
      const leads = await this.auctionRepo.countTwoDigitLeads(
        userId,
        auctionId,
      );
      if (leads >= cfg.two_digit.lead_cap) {
        throw new ConflictException({
          code: 'LEAD_CAP',
          message: `You can lead at most ${cfg.two_digit.lead_cap} 2-digit auctions at once`,
        });
      }
    }

    const delta = dto.amount - (own?.escrowed ?? 0);
    let bid: BidRow;
    try {
      bid = await this.bidRepo.createPending({
        auctionId,
        userId,
        amount: dto.amount,
        delta,
        idempotencyKey: dto.idempotencyKey,
      });
    } catch (error) {
      if (this.isDuplicateKeyError(error)) {
        const dup = await this.bidRepo.findByIdempotencyKey(dto.idempotencyKey);
        if (dup) return this.replayBid(dup, userId, auctionId);
      }
      throw error;
    }
    const bidId = String(bid._id);

    // Escrow the new RG. If this fails nothing else has changed.
    let txId: string | null = null;
    if (delta > 0) {
      try {
        const debit = await this.walletService.applyDebit({
          userId,
          currency: WalletCurrency.RG,
          amount: delta,
          source: WalletSource.AUCTION,
          referenceType: 'plate_auction',
          referenceId: auctionId,
          idempotencyKey: PLATE_AUCTION_WALLET_KEYS.debit(bidId),
          meta: { plateKey: auction.plateKey, bidId, maxBid: dto.amount },
        });
        txId = debit.transactionId;
      } catch (error) {
        await this.bidRepo.deletePending(bidId);
        throw error;
      }
    }

    await this.bidRepo.setMax(auctionId, userId, dto.amount, now);
    const ext = antiSnipe(auction.endsAt, now, auction.antiSnipeExtensionMs);
    const updated = await this.auctionRepo.applyStanding(auctionId, now, {
      price: after.price,
      leaderId: after.leaderId,
      endsAt: ext,
    });
    if (!updated) {
      // Cannot happen under the lock unless the auction just ended; the
      // close sweep returns this escrow with the others.
      this.logger.error(`Bid ${bidId}: standing not written on ${auctionId}`);
    }
    await this.bidRepo.markActive(bidId, {
      walletDebitTransactionId: txId,
      priceAfter: after.price,
      leading,
      auto,
    });

    const view = updated ?? auction;
    const next = nextMinBid(
      after.price,
      true,
      auction.minBid,
      auction.bidIncrement,
    );
    const leaderName = after.leaderId
      ? ((
          await this.plates.displayNames([new Types.ObjectId(after.leaderId)])
        ).get(after.leaderId) ?? null)
      : null;
    this.socketService.emitPlateAuctionBidUpdated({
      auctionId,
      plateKey: auction.plateKey,
      display: auction.display,
      bidId,
      currentHighestBid: after.price,
      nextMinBid: next,
      leaderName,
      bidCount: view.bidCount,
      endsAt: new Date(view.endsAt).toISOString(),
      antiSnipeApplied: Boolean(ext),
    });
    if (ext) {
      this.socketService.emitPlateAuctionTimerExtended({
        auctionId,
        plateKey: auction.plateKey,
        endsAt: ext.toISOString(),
        extendedByMs: auction.antiSnipeExtensionMs,
      });
    }

    // NT-017 to the Captain who lost the lead (push only: their escrow stays
    // in until close, #16).
    if (before.leaderId && before.leaderId !== after.leaderId) {
      void this.notif.auctionOutbid({
        userId: before.leaderId,
        auctionId,
        newBidId: bidId,
        plate: auction.display,
        currentBid: after.price,
        endsAt: new Date(view.endsAt),
      });
    }

    return {
      data: {
        auctionId,
        bidId,
        maxBid: dto.amount,
        escrowed: dto.amount,
        leading,
        currentHighestBid: after.price,
        nextMinBid: next,
        endsAt: new Date(view.endsAt),
        antiSnipeApplied: Boolean(ext),
        replay: false,
      },
    };
  }

  private async replayBid(
    bid: BidRow,
    userId: string,
    auctionId: string,
  ): Promise<{ data: PlaceBidResult }> {
    if (String(bid.userId) !== userId || String(bid.auctionId) !== auctionId) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This idempotency key belongs to another bid',
      });
    }
    const auction = await this.auctionRepo.findById(auctionId);
    const escrow = await this.bidRepo.findEscrow(auctionId, userId);
    return {
      data: {
        auctionId,
        bidId: String(bid._id),
        maxBid: bid.amount,
        escrowed: escrow?.escrowed ?? 0,
        leading: String(auction.currentHighestBidderId) === userId,
        currentHighestBid: auction.currentHighestBid,
        nextMinBid: nextMinBid(
          auction.currentHighestBid,
          auction.currentHighestBidderId !== null,
          auction.minBid,
          auction.bidIncrement,
        ),
        endsAt: auction.endsAt,
        antiSnipeApplied: false,
        replay: true,
      },
    };
  }

  // ------------------------------------------------------------ lifecycle

  async openScheduledAuctions(asOf: Date = this.clock.now()): Promise<number> {
    const due = await this.auctionRepo.findScheduledToOpen(asOf);
    let opened = 0;
    for (const a of due) {
      const live = await this.auctionRepo.markLive(String(a._id));
      if (live) {
        opened++;
        this.emitAuctionOpened(live);
      }
    }
    return opened;
  }

  async closeDueAuctions(asOf: Date = this.clock.now()): Promise<number> {
    const due = await this.auctionRepo.findLiveToClose(asOf);
    let closed = 0;
    for (const a of due) {
      if (await this.closeSingleAuction(String(a._id))) closed++;
    }
    return closed;
  }

  /** Cron close: try the lock once; a busy auction is retried next minute. */
  async closeSingleAuction(auctionId: string): Promise<boolean> {
    const locked = await this.withAuctionLock(auctionId, 0, () =>
      this.closeLocked(auctionId, { early: false }),
    );
    return locked.acquired ? locked.value : false;
  }

  /**
   * Close (#16, #31). No escrow → the plate goes back to the Crown pool.
   * Otherwise the leader owns the plate permanently at the closing price;
   * their unused escrow and every other escrow come back through the
   * ledger. Every step is idempotent, so a failed close is safe to retry.
   */
  private async closeLocked(
    auctionId: string,
    opts: { early: boolean },
  ): Promise<boolean> {
    const auction = await this.auctionRepo.findById(auctionId);
    if (auction.status !== PlateAuctionStatus.LIVE) return false;
    if (!opts.early && new Date(auction.endsAt) > this.clock.now())
      return false;

    try {
      await this.returnOrphans(auctionId);
      const escrows = await this.bidRepo.activeEscrows(auctionId);
      const st = standing(
        this.entries(escrows),
        auction.minBid,
        auction.bidIncrement,
      );

      if (!st.leaderId) {
        const closed = await this.auctionRepo.closeAuction(auctionId, {
          winnerUserId: null,
          finalPrice: null,
          reserveMet: false,
          closeReason: PlateAuctionCloseReason.RESERVE_NOT_MET,
        });
        this.emitAuctionEnded(closed ?? auction, null);
        return Boolean(closed);
      }

      const winner = st.leaderId;
      const price = st.price;
      await this.plates.grantCrown(
        winner,
        this.plateOf(auction),
        price,
        auctionId,
      );

      let winnerBalance: number | null = null;
      const refunds: { userId: string; escrowId: string; amount: number }[] =
        [];
      for (const e of escrows) {
        const isWinner = String(e.userId) === winner;
        const back = isWinner ? e.escrowed - price : e.escrowed;
        const tx =
          back > 0
            ? await this.refund(
                e,
                back,
                auctionId,
                isWinner ? 'won_change' : 'lost',
              )
            : null;
        if (isWinner) winnerBalance = tx?.balanceAfter ?? null;
        await this.bidRepo.settleEscrow(e._id, {
          status: isWinner ? PlateEscrowStatus.WON : PlateEscrowStatus.REFUNDED,
          paid: isWinner ? price : null,
          refunded: Math.max(back, 0),
          refundTransactionId: tx?.transactionId ?? null,
        });
        if (!isWinner && back > 0) {
          refunds.push({
            userId: String(e.userId),
            escrowId: String(e._id),
            amount: back,
          });
        }
      }
      await this.bidRepo.settle(auctionId, winner);
      const closed = await this.auctionRepo.closeAuction(auctionId, {
        winnerUserId: winner,
        finalPrice: price,
        reserveMet: true,
        closeReason: PlateAuctionCloseReason.RESERVE_MET,
      });
      if (!closed) return false;

      // EV-005: the RG the winner spent, once, at close.
      this.analytics.emit({
        name: 'currency_spend',
        userId: winner,
        params: {
          currency: 'RG',
          sink: 'auction_bid',
          item_id: auction.plateKey,
          rarity: 'royal',
          amount: price,
          balance_after: winnerBalance ?? (await this.rgBalance(winner)),
          deal_id: '',
          instrument: '',
          discount_pct: 0,
        },
      });
      void this.notif.auctionWon({
        userId: winner,
        auctionId,
        plate: auction.display,
        finalBid: price,
      });
      for (const r of refunds) {
        void this.notif.auctionRefund({
          userId: r.userId,
          auctionId,
          escrowId: r.escrowId,
          plate: auction.display,
          refundRg: r.amount,
          finalBid: price,
          cancelled: false,
        });
      }
      this.emitAuctionEnded(closed, winner);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`Close of ${auctionId} failed: ${message}`);
      await this.auctionRepo.recordCloseFailure(auctionId, message);
      if (opts.early) throw error;
      return false;
    }
  }

  /** Admin close (may be early): the same steps as the timed close. */
  async adminClose(auctionId: string): Promise<AuctionRow> {
    const locked = await this.withAuctionLock(
      auctionId,
      PLATE_AUCTION_LOCK.adminWaitMs,
      async () => {
        const auction = await this.auctionRepo.findById(auctionId);
        if (auction.status !== PlateAuctionStatus.LIVE) {
          throw new BadRequestException('Only live auctions can be closed!');
        }
        return this.closeLocked(auctionId, { early: true });
      },
    );
    if (!locked.acquired) {
      throw new ConflictException(
        'Auction is busy (a bid or close is in progress). Try again.',
      );
    }
    return this.auctionRepo.findById(auctionId);
  }

  /** Admin cancel: every escrow back in full through the ledger; no grant. */
  async adminCancel(auctionId: string): Promise<AuctionRow> {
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
        await this.returnOrphans(auctionId);
        const escrows = await this.bidRepo.activeEscrows(auctionId);
        for (const e of escrows) {
          const tx =
            e.escrowed > 0
              ? await this.refund(e, e.escrowed, auctionId, 'cancelled')
              : null;
          await this.bidRepo.settleEscrow(e._id, {
            status: PlateEscrowStatus.REFUNDED,
            paid: null,
            refunded: e.escrowed,
            refundTransactionId: tx?.transactionId ?? null,
          });
          if (e.escrowed > 0) {
            void this.notif.auctionRefund({
              userId: String(e.userId),
              auctionId,
              escrowId: String(e._id),
              plate: auction.display,
              refundRg: e.escrowed,
              finalBid: auction.currentHighestBid,
              cancelled: true,
            });
          }
        }
        await this.bidRepo.settle(auctionId, null);
        const cancelled = await this.auctionRepo.cancelAuction(auctionId);
        if (!cancelled)
          throw new BadRequestException('Auction could not be cancelled!');
        this.emitAuctionEnded(cancelled, null);
        return cancelled;
      },
    );
    if (!locked.acquired) {
      throw new ConflictException(
        'Auction is busy (a bid or close is in progress). Try again.',
      );
    }
    return locked.value;
  }

  /**
   * ADM-14 Batch summary: 2-digit auctions already counted against the
   * country's week (#31, Monday 00:00 GST; cancelled ones excluded), the
   * weekly cap and the per-Captain lead cap.
   */
  async adminTwoDigitWeek(country: string, at?: Date) {
    const cfg = await this.plates.platesConfig();
    const c = country.toUpperCase();
    const weekStart = gstWeekStart(at ?? this.clock.now());
    const weekEnd = new Date(weekStart.getTime() + 7 * 24 * HOUR);
    const count = await this.auctionRepo.countTwoDigitIn(c, weekStart, weekEnd);
    return {
      data: {
        country: c,
        weekStart,
        weekEnd,
        count,
        cap: cfg.two_digit.batch_size,
        leadCap: cfg.two_digit.lead_cap,
      },
    };
  }

  async adminList(status: PlateAuctionStatus | null, limit = 100) {
    const rows = await this.auctionRepo.list(
      status,
      Math.min(Math.max(limit, 1), 500),
    );
    return { data: await this.summaries(rows) };
  }

  // -------------------------------------------------------------- ledger

  private refund(
    e: EscrowRow,
    amount: number,
    auctionId: string,
    reason: string,
  ) {
    return this.walletService.applyCredit({
      userId: String(e.userId),
      currency: WalletCurrency.RG,
      amount,
      source: WalletSource.REFUND,
      referenceType: 'plate_auction',
      referenceId: auctionId,
      idempotencyKey: PLATE_AUCTION_WALLET_KEYS.refund(String(e._id)),
      meta: { reason, escrowId: String(e._id) },
    });
  }

  /**
   * A bid interrupted between its debit and its escrow row: when the debit
   * is on the ledger, return it (its own refund key); then drop the row.
   */
  private async returnOrphans(auctionId: string): Promise<void> {
    for (const bid of await this.bidRepo.findPending(auctionId)) {
      const bidId = String(bid._id);
      const debit = await this.walletService.findTransactionByIdempotencyKey(
        PLATE_AUCTION_WALLET_KEYS.debit(bidId),
      );
      const escrow = await this.bidRepo.findEscrow(
        auctionId,
        String(bid.userId),
      );
      // The escrow already holds this max: the bid only missed markActive.
      if (debit && !(escrow && escrow.max >= bid.amount)) {
        await this.walletService.applyCredit({
          userId: String(bid.userId),
          currency: WalletCurrency.RG,
          amount: debit.amount,
          source: WalletSource.REFUND,
          referenceType: 'plate_auction',
          referenceId: auctionId,
          idempotencyKey: PLATE_AUCTION_WALLET_KEYS.orphan(bidId),
          meta: { reason: 'interrupted_bid', bidId },
        });
      }
      await this.bidRepo.deletePending(bidId);
    }
  }

  private async rgBalance(userId: string): Promise<number> {
    try {
      return (await this.walletService.getBalances(userId)).data.totalRg ?? 0;
    } catch {
      return 0;
    }
  }

  // ------------------------------------------------------------- helpers

  private async signedUp(userId: string): Promise<boolean> {
    const docs = await this.providers.findActiveByUserId(userId, {
      authType: 1,
    });
    return docs.some((p) => p.authType !== AuthType.GUEST);
  }

  private entries(escrows: EscrowRow[]): MaxEntry[] {
    return escrows.map((e) => ({
      userId: String(e.userId),
      max: e.max,
      setAt: e.setAt,
    }));
  }

  private plateOf(a: AuctionRow): PlateIdView {
    const p = fromKey(a.plateKey);
    if (!p) throw new BadRequestException(`Bad plate key ${a.plateKey}`);
    return p;
  }

  private stateOf(e: EscrowRow, a: AuctionRow, userId: string): MyBidState {
    if (e.status === PlateEscrowStatus.WON) return 'won';
    if (e.status === PlateEscrowStatus.REFUNDED) return 'refunded';
    return String(a.currentHighestBidderId) === userId ? 'leading' : 'outbid';
  }

  private rejectionText(code: string): string {
    switch (code) {
      case 'BID_OFF_STEP':
        return 'Bids go up in fixed steps';
      case 'BID_TOO_LOW':
        return 'Bid at least the next minimum';
      case 'MAX_NOT_RAISED':
        return 'Raise your max above your current max';
      default:
        return 'Bids are whole RG';
    }
  }

  private assertAuctionOpen(auction: AuctionRow, now: Date): void {
    if (auction.status !== PlateAuctionStatus.LIVE) {
      throw new BadRequestException({
        code: 'AUCTION_NOT_LIVE',
        message: 'Auction is not live!',
      });
    }
    if (new Date(auction.startsAt) > now || new Date(auction.endsAt) <= now) {
      throw new BadRequestException({
        code: 'AUCTION_NOT_LIVE',
        message: 'Auction is not accepting bids!',
      });
    }
  }

  /** Cards for the app; `reminded` is set only when the Captain is known. */
  private async summaries(
    rows: AuctionRow[],
    userId?: string,
  ): Promise<PlateAuctionSummary[]> {
    const ids = rows.flatMap((r) =>
      [r.currentHighestBidderId, r.winnerUserId].filter(
        (id): id is Types.ObjectId => id !== null && id !== undefined,
      ),
    );
    const upcoming = rows
      .filter((r) => r.status === PlateAuctionStatus.SCHEDULED)
      .map((r) => String(r._id));
    const [names, bidders, reminded] = await Promise.all([
      this.plates.displayNames(ids),
      this.bidRepo.bidderCounts(rows.map((r) => r._id)),
      userId && upcoming.length > 0
        ? this.reminders.remindedIds(
            userId,
            PlateReminderTarget.AUCTION,
            upcoming,
          )
        : Promise.resolve(new Set<string>()),
    ]);
    const now = this.clock.now();
    return rows.map((r) => ({
      id: String(r._id),
      plateKey: r.plateKey,
      country: r.country,
      code: r.code,
      number: r.number,
      display: r.display,
      kind: r.kind,
      crownKind: crownKindOf(r.code, r.number),
      batchId: r.batchId ?? null,
      status: r.status,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      vipUntil: r.vipUntil,
      minBid: r.minBid,
      bidIncrement: r.bidIncrement,
      nextMinBid: nextMinBid(
        r.currentHighestBid,
        Boolean(r.currentHighestBidderId),
        r.minBid,
        r.bidIncrement,
      ),
      currentHighestBid: r.currentHighestBid,
      leaderName: r.currentHighestBidderId
        ? (names.get(String(r.currentHighestBidderId)) ?? '')
        : null,
      bidCount: r.bidCount,
      bidderCount: bidders.get(String(r._id)) ?? 0,
      reserveMet: r.reserveMet,
      winnerName: r.winnerUserId
        ? (names.get(String(r.winnerUserId)) ?? '')
        : null,
      finalPrice: r.finalPrice ?? null,
      closeReason: r.closeReason ?? null,
      reminded: reminded.has(String(r._id)),
      serverNow: now,
    }));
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
      if (Date.now() >= deadline) return { acquired: false };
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

  private emitAuctionOpened(a: AuctionRow): void {
    this.socketService.emitPlateAuctionOpened({
      auctionId: String(a._id),
      plateKey: a.plateKey,
      display: a.display,
      kind: a.kind,
      startsAt: new Date(a.startsAt).toISOString(),
      endsAt: new Date(a.endsAt).toISOString(),
      vipUntil: new Date(a.vipUntil).toISOString(),
      minBid: a.minBid,
      bidIncrement: a.bidIncrement,
    });
  }

  private emitAuctionEnded(a: AuctionRow, winnerId: string | null): void {
    void (async () => {
      const winnerName = winnerId
        ? ((await this.plates.displayNames([new Types.ObjectId(winnerId)])).get(
            winnerId,
          ) ?? '')
        : null;
      this.socketService.emitPlateAuctionEnded({
        auctionId: String(a._id),
        plateKey: a.plateKey,
        display: a.display,
        reserveMet: a.reserveMet,
        winnerName,
        finalPrice: a.finalPrice ?? null,
        closeReason: a.closeReason ?? PlateAuctionCloseReason.CANCELLED,
      });
    })().catch((error: unknown) => {
      this.logger.warn(`auction ended emit failed: ${String(error)}`);
    });
  }

  // -------------------------------------------------------------- export

  /** SET-14 data export hook (Legal Rule 2): this Captain's bids. */
  exportBids(userId: string): Promise<unknown[]> {
    return this.bidRepo.findForExport(userId);
  }

  /** SET-14: this Captain's auction escrows. */
  exportEscrows(userId: string): Promise<unknown[]> {
    return this.bidRepo.escrowsForExport(userId);
  }
}
