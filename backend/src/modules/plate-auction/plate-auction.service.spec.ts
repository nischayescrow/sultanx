import { Test } from '@nestjs/testing';
import { Types } from 'mongoose';
import { PlateAuctionService } from './plate-auction.service';
import { PlateAuctionRepository } from './repositories/plate-auction.repository';
import { PlateBidRepository } from './repositories/plate-bid.repository';
import { WalletService } from '../wallet/wallet.service';
import { RedisService } from '../redis/redis.service';
import { ClockService } from '../clock/clock.service';
import { ServerAnalyticsService } from '../analytics/server-analytics.service';
import { UserAuthProviderService } from '../user-auth-provider/user-auth-provider.service';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import { VipStatusService } from '../player-inventory/vip-status.service';
import { PlatesService } from '../plates/plates.service';
import { SocketService } from '../socket/socket.service';
import { NotifTriggerService } from '../notif/notif-trigger.service';
import { PlateReminderRepository } from '../plates/plate-reminder.repository';
import { PLATES_DEFAULTS } from '../config/keys/plates.schema';
import {
  PlateAuctionCloseReason,
  PlateAuctionKind,
  PlateAuctionStatus,
  PlateBidStatus,
  PlateEscrowStatus,
} from './types/plate-auction.type';

/**
 * M20 Crown auctions over in-memory repositories: Max bid escrow, the
 * closing price, refunds at close, VIP window, guest block, 2-digit lead
 * cap, anti-snipe, idempotent bids and close retries; Remind me (round 2).
 */

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/require-await */

const HOUR = 3600_000;
const A = new Types.ObjectId().toHexString();
const B = new Types.ObjectId().toHexString();
const C = new Types.ObjectId().toHexString();
const GUEST = new Types.ObjectId().toHexString();

type Row = Record<string, any>;

function fakeRepos(clock: { now: () => Date }) {
  const auctions = new Map<string, Row>();
  const bids: Row[] = [];
  const escrows: Row[] = [];
  const auctionRepo = {
    findById: jest.fn(async (id: string) => {
      const a = auctions.get(id);
      if (!a) throw new Error('not found');
      return { ...a };
    }),
    findByIds: jest.fn(async (ids: Types.ObjectId[]) =>
      ids
        .map((i) => auctions.get(String(i)))
        .filter(Boolean)
        .map((a) => ({ ...a })),
    ),
    findOpen: jest.fn(async () => [...auctions.values()]),
    findOpenByKeys: jest.fn(async (keys: string[]) =>
      [...auctions.values()].filter(
        (a) =>
          keys.includes(a.plateKey) && ['scheduled', 'live'].includes(a.status),
      ),
    ),
    countTwoDigitIn: jest.fn(async () => 0),
    create: jest.fn(async (row: Row, now: Date) => {
      const _id = new Types.ObjectId();
      const a = {
        ...row,
        _id,
        status: row.startsAt <= now ? 'live' : 'scheduled',
        currentHighestBid: 0,
        currentHighestBidderId: null,
        bidCount: 0,
        reserveMet: false,
        winnerUserId: null,
        finalPrice: null,
        closeReason: null,
      };
      auctions.set(String(_id), a);
      return { ...a };
    }),
    applyStanding: jest.fn(async (id: string, now: Date, s: Row) => {
      const a = auctions.get(id)!;
      if (a.status !== 'live' || a.endsAt <= now) return null;
      a.currentHighestBid = s.price;
      a.currentHighestBidderId = s.leaderId
        ? new Types.ObjectId(s.leaderId)
        : null;
      if (s.endsAt) a.endsAt = s.endsAt;
      a.bidCount++;
      return { ...a };
    }),
    countTwoDigitLeads: jest.fn(
      async (userId: string, except: string) =>
        [...auctions.values()].filter(
          (a) =>
            a.status === 'live' &&
            a.kind === 'two_digit' &&
            String(a.currentHighestBidderId) === userId &&
            String(a._id) !== except,
        ).length,
    ),
    closeAuction: jest.fn(async (id: string, p: Row) => {
      const a = auctions.get(id)!;
      if (a.status !== 'live') return null;
      Object.assign(a, {
        status: 'closed',
        winnerUserId: p.winnerUserId
          ? new Types.ObjectId(p.winnerUserId)
          : null,
        finalPrice: p.finalPrice,
        reserveMet: p.reserveMet,
        closeReason: p.closeReason,
      });
      return { ...a };
    }),
    cancelAuction: jest.fn(async (id: string) => {
      const a = auctions.get(id)!;
      a.status = 'cancelled';
      a.closeReason = 'cancelled';
      return { ...a };
    }),
    recordCloseFailure: jest.fn(async (id: string, msg: string) => {
      const a = auctions.get(id)!;
      a.closeAttempts = (a.closeAttempts ?? 0) + 1;
      a.lastCloseError = msg;
      return { ...a };
    }),
  };
  const bidRepo = {
    findByIdempotencyKey: jest.fn(
      async (k: string) => bids.find((b) => b.idempotencyKey === k) ?? null,
    ),
    createPending: jest.fn(async (i: Row) => {
      if (bids.some((b) => b.idempotencyKey === i.idempotencyKey)) {
        throw Object.assign(new Error('dup'), { code: 11000 });
      }
      const b = {
        ...i,
        _id: new Types.ObjectId(),
        auctionId: new Types.ObjectId(i.auctionId),
        userId: new Types.ObjectId(i.userId),
        status: PlateBidStatus.PENDING,
        createdAt: clock.now(),
      };
      bids.push(b);
      return { ...b };
    }),
    markActive: jest.fn(async (id: string, v: Row) => {
      const b = bids.find((x) => String(x._id) === id)!;
      const { auto, ...rest } = v as Row & {
        auto?: { userId: string; price: number } | null;
      };
      Object.assign(b, rest, { status: PlateBidStatus.ACTIVE });
      if (auto)
        Object.assign(b, {
          autoUserId: new Types.ObjectId(auto.userId),
          autoPrice: auto.price,
        });
      return { ...b };
    }),
    deletePending: jest.fn(async (id: string) => {
      const i = bids.findIndex(
        (x) => String(x._id) === id && x.status === PlateBidStatus.PENDING,
      );
      if (i >= 0) bids.splice(i, 1);
    }),
    findPending: jest.fn(async (auctionId: string) =>
      bids.filter(
        (b) =>
          String(b.auctionId) === auctionId &&
          b.status === PlateBidStatus.PENDING,
      ),
    ),
    settle: jest.fn(async (auctionId: string, winner: string | null) => {
      for (const b of bids) {
        if (String(b.auctionId) !== auctionId) continue;
        if (![PlateBidStatus.ACTIVE, PlateBidStatus.PENDING].includes(b.status))
          continue;
        b.status =
          winner && String(b.userId) === winner
            ? PlateBidStatus.WON
            : PlateBidStatus.REFUNDED;
      }
    }),
    feed: jest.fn(async (auctionId: string) =>
      bids
        .filter(
          (b) =>
            String(b.auctionId) === auctionId &&
            b.status !== PlateBidStatus.PENDING,
        )
        .reverse()
        .map((b) => ({ ...b })),
    ),
    markWinSeen: jest.fn(
      async (auctionId: string, userId: string, at: Date) => {
        const e = escrows.find(
          (x) =>
            String(x.auctionId) === auctionId &&
            String(x.userId) === userId &&
            x.status === PlateEscrowStatus.WON,
        );
        if (e && !e.winSeenAt) e.winSeenAt = at;
        return Boolean(e);
      },
    ),
    bidderCounts: jest.fn(
      async (ids: Types.ObjectId[]) =>
        new Map(
          ids.map((id) => [
            String(id),
            escrows.filter((e) => String(e.auctionId) === String(id)).length,
          ]),
        ),
    ),
    findEscrow: jest.fn(
      async (auctionId: string, userId: string) =>
        escrows.find(
          (e) =>
            String(e.auctionId) === auctionId && String(e.userId) === userId,
        ) ?? null,
    ),
    activeEscrows: jest.fn(async (auctionId: string) =>
      escrows
        .filter(
          (e) =>
            String(e.auctionId) === auctionId &&
            e.status === PlateEscrowStatus.ACTIVE,
        )
        .map((e) => ({ ...e })),
    ),
    setMax: jest.fn(
      async (auctionId: string, userId: string, max: number, setAt: Date) => {
        let e = escrows.find(
          (x) =>
            String(x.auctionId) === auctionId && String(x.userId) === userId,
        );
        if (!e) {
          e = {
            _id: new Types.ObjectId(),
            auctionId: new Types.ObjectId(auctionId),
            userId: new Types.ObjectId(userId),
          };
          escrows.push(e);
        }
        // setAt is when this max was set: equal maxes go to the earlier one.
        Object.assign(e, {
          max,
          setAt,
          escrowed: max,
          status: PlateEscrowStatus.ACTIVE,
          paid: null,
          refunded: null,
        });
        return { ...e };
      },
    ),
    settleEscrow: jest.fn(async (id: Types.ObjectId, v: Row) => {
      const e = escrows.find(
        (x) =>
          String(x._id) === String(id) && x.status === PlateEscrowStatus.ACTIVE,
      );
      if (!e) return null;
      Object.assign(e, v, { escrowed: 0 });
      return { ...e };
    }),
    escrowsOf: jest.fn(async (userId: string) =>
      escrows.filter((e) => String(e.userId) === userId).map((e) => ({ ...e })),
    ),
  };
  return { auctions, bids, escrows, auctionRepo, bidRepo };
}

function fakeWallet(start: number) {
  const balance = new Map<string, number>();
  const txs = new Map<string, Row>();
  const get = (u: string) => balance.get(u) ?? start;
  const apply = (sign: 1 | -1) =>
    jest.fn(async (p: Row) => {
      const hit = txs.get(p.idempotencyKey);
      if (hit) return { ...hit, idempotentReplay: true };
      const before = get(p.userId);
      const after = before + sign * p.amount;
      if (after < 0) throw new Error('INSUFFICIENT_RG');
      balance.set(p.userId, after);
      const tx = {
        transactionId: `tx:${p.idempotencyKey}`,
        amount: p.amount,
        balanceBefore: before,
        balanceAfter: after,
        idempotentReplay: false,
      };
      txs.set(p.idempotencyKey, tx);
      return tx;
    });
  return {
    balance: get,
    txs,
    applyDebit: apply(-1),
    applyCredit: apply(1),
    findTransactionByIdempotencyKey: jest.fn(
      async (k: string) => txs.get(k) ?? null,
    ),
    getBalances: jest.fn(async (u: string) => ({ data: { totalRg: get(u) } })),
  };
}

const code = (c: string) => ({
  response: expect.objectContaining({ code: c }),
});

/** In-memory `plate_reminders` with the repository's claim-once rules. */
function fakeReminders() {
  const rows: Row[] = [];
  const mine = (u: string, t: string, id: string) => (r: Row) =>
    String(r.userId) === u && r.target === t && String(r.targetId) === id;
  return {
    rows,
    set: jest.fn(async (u: string, t: string, id: string, opensAt: Date) => {
      const r = rows.find(mine(u, t, id));
      if (r) {
        Object.assign(r, { opensAt, sentAt: null });
        return false;
      }
      rows.push({
        _id: new Types.ObjectId(),
        userId: new Types.ObjectId(u),
        target: t,
        targetId: new Types.ObjectId(id),
        opensAt,
        sentAt: null,
      });
      return true;
    }),
    clear: jest.fn(async (u: string, t: string, id: string) => {
      const i = rows.findIndex((r) => mine(u, t, id)(r) && r.sentAt === null);
      if (i >= 0) rows.splice(i, 1);
      return i >= 0;
    }),
    remindedIds: jest.fn(
      async (u: string, t: string, ids: string[]) =>
        new Set(
          rows
            .filter(
              (r) =>
                String(r.userId) === u &&
                r.target === t &&
                r.sentAt === null &&
                ids.includes(String(r.targetId)),
            )
            .map((r) => String(r.targetId)),
        ),
    ),
    due: jest.fn(async (t: string, at: Date, limit: number) =>
      rows
        .filter((r) => r.target === t && r.sentAt === null && r.opensAt <= at)
        .slice(0, limit)
        .map((r) => ({ ...r })),
    ),
    reschedule: jest.fn(async (id: Types.ObjectId, opensAt: Date) => {
      const r = rows.find((x) => x._id.equals(id) && x.sentAt === null);
      if (r) r.opensAt = opensAt;
    }),
    claim: jest.fn(async (id: Types.ObjectId, at: Date) => {
      const r = rows.find((x) => x._id.equals(id) && x.sentAt === null);
      if (!r) return false;
      r.sentAt = at;
      return true;
    }),
    purge: jest.fn(),
  };
}

describe('PlateAuctionService (M20 Crown auctions)', () => {
  let service: PlateAuctionService;
  let now: Date;
  let repos: ReturnType<typeof fakeRepos>;
  let wallet: ReturnType<typeof fakeWallet>;
  let vipActive: jest.Mock;
  let reminders: ReturnType<typeof fakeReminders>;
  const plates = {
    platesConfig: jest.fn(async () => PLATES_DEFAULTS),
    grantCrown: jest.fn(async () => ({})),
    displayNames: jest.fn(
      async (ids: Types.ObjectId[]) =>
        new Map(ids.map((i) => [String(i), `Cap-${String(i).slice(-3)}`])),
    ),
    cards: jest.fn(),
  };
  const notif = {
    auctionOutbid: jest.fn().mockResolvedValue(undefined),
    auctionWon: jest.fn().mockResolvedValue(undefined),
    auctionRefund: jest.fn().mockResolvedValue(undefined),
    crownAuctionReminder: jest.fn().mockResolvedValue(undefined),
  };
  const analytics = { emit: jest.fn() };
  const socket = {
    emitPlateAuctionBidUpdated: jest.fn(),
    emitPlateAuctionTimerExtended: jest.fn(),
    emitPlateAuctionEnded: jest.fn(),
    emitPlateAuctionOpened: jest.fn(),
  };

  let n = 0;
  const key = () => `bid-key-${++n}-xxxxxxxx`;

  /** A live auction; `kind` picks Crown (1,000/+100) or 2-digit (500/+50). */
  function seed(kind: 'crown' | 'two_digit' = 'crown', over: Row = {}) {
    const _id = new Types.ObjectId();
    const two = kind === 'two_digit';
    repos.auctions.set(String(_id), {
      _id,
      plateKey: two ? 'UAE:D:77' : 'UAE:A:7',
      country: 'UAE',
      code: two ? 'D' : 'A',
      number: two ? '77' : '7',
      display: two ? 'D 77' : 'A 7',
      kind,
      batchId: null,
      status: PlateAuctionStatus.LIVE,
      startsAt: new Date(now.getTime() - 3 * HOUR),
      endsAt: new Date(now.getTime() + 20 * HOUR),
      vipUntil: new Date(now.getTime() - HOUR),
      minBid: two ? 500 : 1000,
      bidIncrement: two ? 50 : 100,
      antiSnipeExtensionMs: 120_000,
      currentHighestBid: 0,
      currentHighestBidderId: null,
      bidCount: 0,
      reserveMet: false,
      winnerUserId: null,
      finalPrice: null,
      closeReason: null,
      closeAttempts: 0,
      ...over,
    });
    return String(_id);
  }

  const bid = (
    userId: string,
    auctionId: string,
    amount: number,
    idempotencyKey = key(),
  ) => service.placeBid(userId, auctionId, { amount, idempotencyKey });

  beforeEach(async () => {
    jest.clearAllMocks();
    now = new Date('2026-11-22T12:00:00Z');
    const clock = { now: () => now };
    repos = fakeRepos(clock);
    wallet = fakeWallet(100_000);
    reminders = fakeReminders();
    vipActive = jest.fn(async () => false);
    const redis = {
      tryLock: jest.fn(async () => true),
      unlock: jest.fn(async () => true),
    };
    const providers = {
      findActiveByUserId: jest.fn(async (u: string) => [
        { authType: u === GUEST ? AuthType.GUEST : AuthType.GOOGLE },
      ]),
    };
    const mod = await Test.createTestingModule({
      providers: [
        PlateAuctionService,
        { provide: PlateAuctionRepository, useValue: repos.auctionRepo },
        { provide: PlateBidRepository, useValue: repos.bidRepo },
        { provide: WalletService, useValue: wallet },
        { provide: RedisService, useValue: redis },
        { provide: ClockService, useValue: clock },
        { provide: ServerAnalyticsService, useValue: analytics },
        { provide: UserAuthProviderService, useValue: providers },
        { provide: VipStatusService, useValue: { isActive: vipActive } },
        { provide: PlatesService, useValue: plates },
        { provide: SocketService, useValue: socket },
        { provide: NotifTriggerService, useValue: notif },
        { provide: PlateReminderRepository, useValue: reminders },
      ],
    }).compile();
    service = mod.get(PlateAuctionService);
  });

  describe('Max bid + escrow (#14)', () => {
    it('a single bidder leads at the opening bid with the full max in escrow', async () => {
      const id = seed();
      const r = (await bid(A, id, 3000)).data;
      expect(r).toMatchObject({
        leading: true,
        currentHighestBid: 1000,
        maxBid: 3000,
        escrowed: 3000,
        nextMinBid: 1100,
      });
      expect(wallet.balance(A)).toBe(100_000 - 3000);
    });

    it('a lower max is outbid at once; the leader stays one step above it', async () => {
      const id = seed();
      await bid(A, id, 3000);
      const r = (await bid(B, id, 1500)).data;
      expect(r).toMatchObject({ leading: false, currentHighestBid: 1600 });
      expect(wallet.balance(B)).toBe(100_000 - 1500);
      expect(notif.auctionOutbid).not.toHaveBeenCalled();
    });

    it('a higher max leads at the old max + 1 step; NT-017 to the old leader', async () => {
      const id = seed();
      await bid(A, id, 3000);
      const r = (await bid(B, id, 5000)).data;
      expect(r).toMatchObject({ leading: true, currentHighestBid: 3100 });
      expect(notif.auctionOutbid).toHaveBeenCalledWith(
        expect.objectContaining({ userId: A, plate: 'A 7', currentBid: 3100 }),
      );
      // The outbid escrow stays in until close (#16).
      expect(wallet.balance(A)).toBe(100_000 - 3000);
    });

    it('the leader raising their max pays only the difference; the price holds', async () => {
      const id = seed();
      await bid(A, id, 3000);
      await bid(B, id, 1500);
      const r = (await bid(A, id, 4000)).data;
      expect(r).toMatchObject({
        leading: true,
        currentHighestBid: 1600,
        escrowed: 4000,
      });
      expect(wallet.balance(A)).toBe(100_000 - 4000);
      expect(wallet.applyDebit).toHaveBeenLastCalledWith(
        expect.objectContaining({ amount: 1000 }),
      );
    });

    it('rejects off-step and too-low bids before any RG moves', async () => {
      const id = seed();
      await bid(A, id, 3000);
      await expect(bid(B, id, 1550)).rejects.toMatchObject(
        code('BID_OFF_STEP'),
      );
      await expect(bid(B, id, 1000)).rejects.toMatchObject(code('BID_TOO_LOW'));
      await expect(bid(A, id, 3000)).rejects.toMatchObject(
        code('MAX_NOT_RAISED'),
      );
      expect(wallet.balance(B)).toBe(100_000);
    });

    it('a retry with the same key is the same bid: no second debit', async () => {
      const id = seed();
      const k = key();
      await bid(A, id, 3000, k);
      const again = (await bid(A, id, 3000, k)).data;
      expect(again).toMatchObject({
        replay: true,
        maxBid: 3000,
        escrowed: 3000,
        leading: true,
      });
      expect(wallet.applyDebit).toHaveBeenCalledTimes(1);
      await expect(bid(B, id, 3000, k)).rejects.toMatchObject(
        code('IDEMPOTENCY_KEY_REUSED'),
      );
    });

    it('a failed debit leaves no bid row and no escrow', async () => {
      const id = seed();
      wallet.applyDebit.mockRejectedValueOnce(new Error('INSUFFICIENT_RG'));
      await expect(bid(A, id, 3000)).rejects.toThrow('INSUFFICIENT_RG');
      expect(repos.bids).toHaveLength(0);
      expect(repos.escrows).toHaveLength(0);
    });

    it('no bids once the auction has ended', async () => {
      const id = seed('crown', { endsAt: new Date(now.getTime() - 1) });
      await expect(bid(A, id, 1000)).rejects.toMatchObject(
        code('AUCTION_NOT_LIVE'),
      );
    });
  });

  describe('access and timing', () => {
    it('guests cannot bid (#20): Sign up', async () => {
      const id = seed();
      await expect(bid(GUEST, id, 1000)).rejects.toMatchObject(
        code('guest_must_link'),
      );
      expect(wallet.applyDebit).not.toHaveBeenCalled();
    });

    it('VIP window (#17): non-members wait; members bid', async () => {
      const id = seed('crown', { vipUntil: new Date(now.getTime() + HOUR) });
      await expect(bid(A, id, 1000)).rejects.toMatchObject(code('VIP_WINDOW'));
      vipActive.mockResolvedValue(true);
      await expect(bid(A, id, 1000)).resolves.toBeDefined();
    });

    it('2-digit lead cap (#31): a 4th lead is refused before the debit', async () => {
      const ids = [
        seed('two_digit'),
        seed('two_digit'),
        seed('two_digit'),
        seed('two_digit'),
      ];
      for (const id of ids.slice(0, 3)) await bid(A, id, 500);
      const before = wallet.balance(A);
      await expect(bid(A, ids[3], 500)).rejects.toMatchObject(code('LEAD_CAP'));
      expect(wallet.balance(A)).toBe(before);
      // Raising the max on a plate already led is not a new lead.
      await expect(bid(A, ids[0], 600)).resolves.toBeDefined();
    });

    it('anti-snipe (#15): a bid in the last 2 minutes adds 2 minutes', async () => {
      const end = new Date(now.getTime() + 60_000);
      const id = seed('crown', { endsAt: end });
      const r = (await bid(A, id, 1000)).data;
      expect(r.antiSnipeApplied).toBe(true);
      expect(r.endsAt).toEqual(new Date(end.getTime() + 120_000));
      expect(socket.emitPlateAuctionTimerExtended).toHaveBeenCalled();
    });
  });

  describe('close (#16, #31)', () => {
    /** The GDD example: maxes 1,200 / 3,000 / 5,000 → A wins at 3,100. */
    async function threeBidders() {
      const id = seed();
      await bid(C, id, 1200);
      await bid(B, id, 3000);
      await bid(A, id, 5000);
      now = new Date(now.getTime() + 21 * HOUR);
      return id;
    }

    it('the winner owns the plate at the second-highest max + 1 step; the rest comes back', async () => {
      const id = await threeBidders();
      expect(await service.closeSingleAuction(id)).toBe(true);
      expect(plates.grantCrown).toHaveBeenCalledWith(
        A,
        expect.objectContaining({ key: 'UAE:A:7' }),
        3100,
        id,
      );
      expect(wallet.balance(A)).toBe(100_000 - 3100);
      expect(wallet.balance(B)).toBe(100_000);
      expect(wallet.balance(C)).toBe(100_000);
      expect(repos.auctions.get(id)).toMatchObject({
        status: 'closed',
        finalPrice: 3100,
        reserveMet: true,
        closeReason: PlateAuctionCloseReason.RESERVE_MET,
      });
      expect(repos.escrows.find((e) => String(e.userId) === A)).toMatchObject({
        status: 'won',
        paid: 3100,
        refunded: 1900,
      });
      expect(analytics.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'currency_spend',
          userId: A,
          params: expect.objectContaining({
            currency: 'RG',
            sink: 'auction_bid',
            amount: 3100,
            balance_after: 100_000 - 3100,
          }),
        }),
      );
      expect(notif.auctionWon).toHaveBeenCalledWith(
        expect.objectContaining({ userId: A, finalBid: 3100, plate: 'A 7' }),
      );
      expect(notif.auctionRefund).toHaveBeenCalledTimes(2);
      expect(
        repos.bids
          .filter((b) => String(b.userId) === A)
          .every((b) => b.status === 'won'),
      ).toBe(true);
    });

    it('no bids: closes with no winner and the plate goes back to the pool', async () => {
      const id = seed();
      now = new Date(now.getTime() + 21 * HOUR);
      expect(await service.closeSingleAuction(id)).toBe(true);
      expect(repos.auctions.get(id)).toMatchObject({
        status: 'closed',
        closeReason: PlateAuctionCloseReason.RESERVE_NOT_MET,
        winnerUserId: null,
      });
      expect(plates.grantCrown).not.toHaveBeenCalled();
    });

    it('not before the end, unless an admin closes early', async () => {
      const id = seed();
      await bid(A, id, 1000);
      expect(await service.closeSingleAuction(id)).toBe(false);
      await service.adminClose(id);
      expect(repos.auctions.get(id)!.status).toBe('closed');
    });

    it('a failed grant is recorded and the retry moves no RG twice', async () => {
      const id = await threeBidders();
      plates.grantCrown.mockRejectedValueOnce(new Error('grant down'));
      expect(await service.closeSingleAuction(id)).toBe(false);
      expect(repos.auctions.get(id)).toMatchObject({
        status: 'live',
        closeAttempts: 1,
        lastCloseError: 'grant down',
      });
      expect(await service.closeSingleAuction(id)).toBe(true);
      expect(wallet.balance(A)).toBe(100_000 - 3100);
      expect(wallet.balance(B)).toBe(100_000);
    });

    it('admin cancel returns every escrow in full and grants nothing', async () => {
      const id = seed();
      await bid(A, id, 5000);
      await bid(B, id, 3000);
      await service.adminCancel(id);
      expect(wallet.balance(A)).toBe(100_000);
      expect(wallet.balance(B)).toBe(100_000);
      expect(plates.grantCrown).not.toHaveBeenCalled();
      expect(notif.auctionRefund).toHaveBeenCalledWith(
        expect.objectContaining({ cancelled: true }),
      );
      expect(repos.auctions.get(id)!.status).toBe('cancelled');
    });

    it('an interrupted bid (debit, no escrow row) is returned at close', async () => {
      const id = seed();
      const pending = await repos.bidRepo.createPending({
        auctionId: id,
        userId: B,
        amount: 2000,
        delta: 2000,
        idempotencyKey: key(),
      });
      await wallet.applyDebit({
        userId: B,
        amount: 2000,
        idempotencyKey: `plate-auction:debit:${String(pending._id)}`,
      });
      now = new Date(now.getTime() + 21 * HOUR);
      await service.closeSingleAuction(id);
      expect(wallet.balance(B)).toBe(100_000);
      expect(repos.bids).toHaveLength(0);
    });
  });

  describe('my bids (STO-25/26)', () => {
    it('Leading / Outbid / Won / Refunded', async () => {
      const id = seed();
      await bid(A, id, 3000);
      await bid(B, id, 1500);
      expect((await service.findMyBids(A)).data[0].state).toBe('leading');
      expect((await service.findMyBids(B)).data[0].state).toBe('outbid');
      now = new Date(now.getTime() + 21 * HOUR);
      await service.closeSingleAuction(id);
      expect((await service.findMyBids(A)).data[0].state).toBe('won');
      expect((await service.findMyBids(B)).data[0].state).toBe('refunded');
    });

    it('the feed marks only the caller’s own bids (isMine, never ids)', async () => {
      const id = seed();
      await bid(A, id, 3000);
      await bid(B, id, 1500);
      const rows = (await service.feed(id, B)).data;
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.filter((r) => r.isMine)).toHaveLength(1);
      for (const r of rows) {
        expect(r).not.toHaveProperty('userId');
        expect(r).not.toHaveProperty('autoUserId');
      }
      // A: the opening bid + the auto-bid that answered B.
      expect(
        (await service.feed(id, A)).data.filter((r) => r.isMine),
      ).toHaveLength(2);
    });

    it('feed rows as the board: each Captain at their own price, the auto-bid its own row, no live max (§36 4a)', async () => {
      const id = seed();
      const a = `Cap-${A.slice(-3)}`;
      const b = `Cap-${B.slice(-3)}`;
      const feed = async (as: string) =>
        (await service.feed(id, as)).data.map(
          (r) =>
            `${r.isMine ? 'You' : r.name} ${r.price}${r.leading ? ' *' : ''}`,
        );

      await bid(A, id, 3000); // A max 3,000: leads at the opening 1,000
      expect(await feed(B)).toEqual([`${a} 1000 *`]);

      await bid(B, id, 1500); // beaten at once: A's auto-bid answers at 1,600
      expect(await feed(B)).toEqual([`${a} 1600 *`, 'You 1500', `${a} 1000 *`]);

      await bid(B, id, 3500); // B overtakes: A auto-bid up to 3,000, B leads at 3,100
      expect(await feed(A)).toEqual([
        `${b} 3100 *`,
        'You 3000',
        'You 1600 *',
        `${b} 1500`,
        'You 1000 *',
      ]);
      // B's live max (3,500) is never shown.
      expect(
        (await service.feed(id, A)).data.map((r) => r.price),
      ).not.toContain(3500);
      // The limit counts rows, not bid actions.
      expect((await service.feed(id, A, 3)).data).toHaveLength(3);
    });

    it('the win popup is marked seen once, for the winner only (win_seen_at)', async () => {
      const id = seed();
      await bid(A, id, 3000);
      await bid(B, id, 1500);
      now = new Date(now.getTime() + 21 * HOUR);
      await service.closeSingleAuction(id);
      expect((await service.findMyBids(A)).data[0].winSeen).toBe(false);
      expect((await service.findById(id, A)).data.mine?.winSeen).toBe(false);
      await expect(service.markWinSeen(id, A)).resolves.toEqual({
        data: { winSeen: true },
      });
      expect((await service.findMyBids(A)).data[0].winSeen).toBe(true);
      expect((await service.findById(id, A)).data.mine?.winSeen).toBe(true);
      await expect(service.markWinSeen(id, B)).rejects.toMatchObject({
        response: { code: 'NOT_WON' },
      });
    });

    it('summaries carry the Crown kind code', async () => {
      const id = seed();
      const d = (await service.findById(id, A)).data;
      expect([
        'single',
        'two_digit',
        'quad',
        'ramadan',
        'headline',
        'name',
      ]).toContain(d.crownKind);
    });

    it('the detail shows the Captain’s own max only', async () => {
      const id = seed();
      await bid(A, id, 3000);
      const other = (await service.findById(id, B)).data;
      expect(other.mine).toBeNull();
      expect(other.leaderName).toMatch(/^Cap-/);
      expect(other.currentHighestBid).toBe(1000);
      const own = (await service.findById(id, A)).data;
      expect(own.mine).toMatchObject({
        maxBid: 3000,
        escrowed: 3000,
        state: 'leading',
      });
    });
  });

  describe('Crown release (#12, #31)', () => {
    const card = (display: string, over: Row = {}) => ({
      display,
      segment: 'crown',
      status: 'crown',
      ...over,
    });

    it('2-digit plates take the batch rules; code A 2-digit the Crown rules', async () => {
      plates.cards.mockResolvedValue([card('D 77'), card('A 77')]);
      const out = (
        await service.createBatch(
          {
            plates: [
              { country: 'UAE', code: 'D', number: '77' },
              { country: 'UAE', code: 'A', number: '77' },
            ],
          },
          'ops',
        )
      ).data;
      expect(out[0]).toMatchObject({
        kind: PlateAuctionKind.TWO_DIGIT,
        minBid: 500,
        bidIncrement: 50,
      });
      expect(
        new Date(out[0].endsAt).getTime() - new Date(out[0].startsAt).getTime(),
      ).toBe(24 * HOUR);
      expect(out[1]).toMatchObject({
        kind: PlateAuctionKind.CROWN,
        minBid: 1000,
        bidIncrement: 100,
      });
      expect(
        new Date(out[1].vipUntil).getTime() -
          new Date(out[1].startsAt).getTime(),
      ).toBe(2 * HOUR);
      expect(socket.emitPlateAuctionOpened).toHaveBeenCalledTimes(2);
    });

    it('refuses non-Crown, owned, and plates already in an auction', async () => {
      plates.cards.mockResolvedValueOnce([
        card('D 1234', { segment: 'direct', status: 'available' }),
      ]);
      await expect(
        service.createBatch(
          { plates: [{ country: 'UAE', code: 'D', number: '1234' }] },
          null,
        ),
      ).rejects.toMatchObject(code('NOT_CROWN'));
      plates.cards.mockResolvedValueOnce([card('A 7', { status: 'taken' })]);
      await expect(
        service.createBatch(
          { plates: [{ country: 'UAE', code: 'A', number: '7' }] },
          null,
        ),
      ).rejects.toMatchObject(code('PLATE_OWNED'));
      seed();
      plates.cards.mockResolvedValueOnce([card('A 7')]);
      await expect(
        service.createBatch(
          { plates: [{ country: 'UAE', code: 'A', number: '7' }] },
          null,
        ),
      ).rejects.toMatchObject(code('AUCTION_OPEN'));
    });

    it('at most 20 2-digit plates per country per week', async () => {
      repos.auctionRepo.countTwoDigitIn.mockResolvedValueOnce(20);
      plates.cards.mockResolvedValueOnce([card('D 55')]);
      await expect(
        service.createBatch(
          { plates: [{ country: 'UAE', code: 'D', number: '55' }] },
          null,
        ),
      ).rejects.toMatchObject(code('TWO_DIGIT_WEEK_CAP'));
    });

    it('batch type: a 2-digit batch takes only #31 plates; Headline / 1-digit none', async () => {
      plates.cards.mockResolvedValueOnce([card('D 77'), card('A 77')]);
      await expect(
        service.createBatch(
          {
            batchType: 'two_digit',
            plates: [
              { country: 'UAE', code: 'D', number: '77' },
              { country: 'UAE', code: 'A', number: '77' },
            ],
          },
          null,
        ),
      ).rejects.toMatchObject(code('BATCH_TYPE_MISMATCH'));
      plates.cards.mockResolvedValueOnce([card('A 7'), card('D 77')]);
      await expect(
        service.createBatch(
          {
            batchType: 'headline',
            plates: [
              { country: 'UAE', code: 'A', number: '7' },
              { country: 'UAE', code: 'D', number: '77' },
            ],
          },
          null,
        ),
      ).rejects.toMatchObject(code('BATCH_TYPE_MISMATCH'));
      plates.cards.mockResolvedValueOnce([card('D 77'), card('E 12')]);
      const out = (
        await service.createBatch(
          {
            batchType: 'two_digit',
            plates: [
              { country: 'UAE', code: 'D', number: '77' },
              { country: 'UAE', code: 'E', number: '12' },
            ],
          },
          null,
        )
      ).data;
      expect(out.map((a) => a.kind)).toEqual([
        PlateAuctionKind.TWO_DIGIT,
        PlateAuctionKind.TWO_DIGIT,
      ]);
    });

    it('two-digit week: the count for the GST week, the cap and the lead cap', async () => {
      repos.auctionRepo.countTwoDigitIn.mockResolvedValueOnce(7);
      const at = new Date('2026-11-22T12:00:00Z');
      const out = (await service.adminTwoDigitWeek('uae', at)).data;
      expect(out).toEqual({
        country: 'UAE',
        weekStart: new Date('2026-11-15T20:00:00.000Z'),
        weekEnd: new Date('2026-11-22T20:00:00.000Z'),
        count: 7,
        cap: 20,
        leadCap: 3,
      });
      expect(repos.auctionRepo.countTwoDigitIn).toHaveBeenLastCalledWith(
        'UAE',
        out.weekStart,
        out.weekEnd,
      );
    });

    it('Crown length stays in 24–72 h', async () => {
      plates.cards.mockResolvedValueOnce([card('A 8')]);
      await expect(
        service.createBatch(
          {
            plates: [{ country: 'UAE', code: 'A', number: '8' }],
            durationHours: 96,
          },
          null,
        ),
      ).rejects.toMatchObject(code('BAD_DURATION'));
    });
  });

  describe('Remind me (STO-24, round 2)', () => {
    const upcoming = () =>
      seed('crown', {
        status: PlateAuctionStatus.SCHEDULED,
        startsAt: new Date(now.getTime() + HOUR),
        endsAt: new Date(now.getTime() + 25 * HOUR),
      });
    const open = (id: string) => {
      now = new Date(now.getTime() + HOUR + 60_000);
      repos.auctions.get(id)!.status = PlateAuctionStatus.LIVE;
    };

    it('set: the Captain sees Reminder on; others do not', async () => {
      const id = upcoming();
      expect((await service.remind(id, A)).data).toEqual({ reminded: true });
      const mineA = (await service.findActive(A)).data.find((s) => s.id === id);
      const mineB = (await service.findActive(B)).data.find((s) => s.id === id);
      expect(mineA?.reminded).toBe(true);
      expect(mineB?.reminded).toBe(false);
    });

    it('set twice keeps one reminder (idempotent)', async () => {
      const id = upcoming();
      await service.remind(id, A);
      await service.remind(id, A);
      expect(reminders.rows).toHaveLength(1);
    });

    it('a live auction takes no reminder: NOT_UPCOMING', async () => {
      const id = seed();
      await expect(service.remind(id, A)).rejects.toMatchObject(
        code('NOT_UPCOMING'),
      );
      expect(reminders.rows).toHaveLength(0);
    });

    it('clear: Reminder off, and clearing again is fine', async () => {
      const id = upcoming();
      await service.remind(id, A);
      expect((await service.unremind(id, A)).data).toEqual({
        reminded: false,
      });
      await service.unremind(id, A);
      const s = (await service.findActive(A)).data.find((x) => x.id === id);
      expect(s?.reminded).toBe(false);
    });

    it('EV-031 reminder_set fires once per change (set, clear), not on repeats', async () => {
      const id = upcoming();
      analytics.emit.mockClear();
      await service.remind(id, A);
      await service.remind(id, A);
      await service.unremind(id, A);
      await service.unremind(id, A);
      const events = analytics.emit.mock.calls
        .map((c) => c[0])
        .filter((e) => e.name === 'reminder_set');
      expect(events).toEqual([
        {
          name: 'reminder_set',
          userId: A,
          params: { target: 'auction', target_id: id, action: 'set' },
        },
        {
          name: 'reminder_set',
          userId: A,
          params: { target: 'auction', target_id: id, action: 'clear' },
        },
      ]);
    });

    it('the push goes once, when the auction opens', async () => {
      const id = upcoming();
      await service.remind(id, A);
      expect(await service.sendDueAuctionReminders()).toBe(0);
      open(id);
      expect(await service.sendDueAuctionReminders()).toBe(1);
      expect(await service.sendDueAuctionReminders()).toBe(0);
      expect(notif.crownAuctionReminder).toHaveBeenCalledTimes(1);
      expect(notif.crownAuctionReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: A,
          auctionId: id,
          plate: 'A 7',
          hours: 24, // NT-036 "Bidding is open for {hours} h"
          startRg: repos.auctions.get(id)!.minBid,
        }),
      );
    });

    it('a due auction the cron has not opened yet waits for the next tick', async () => {
      const id = upcoming();
      await service.remind(id, A);
      now = new Date(now.getTime() + HOUR + 60_000);
      expect(await service.sendDueAuctionReminders()).toBe(0);
      expect(reminders.rows[0].sentAt).toBeNull();
      repos.auctions.get(id)!.status = PlateAuctionStatus.LIVE;
      expect(await service.sendDueAuctionReminders()).toBe(1);
    });

    it('no push for a cleared reminder', async () => {
      const id = upcoming();
      await service.remind(id, A);
      await service.unremind(id, A);
      open(id);
      expect(await service.sendDueAuctionReminders()).toBe(0);
      expect(notif.crownAuctionReminder).not.toHaveBeenCalled();
    });

    it('a cancelled auction is claimed without a push', async () => {
      const id = upcoming();
      await service.remind(id, A);
      now = new Date(now.getTime() + HOUR + 60_000);
      repos.auctions.get(id)!.status = PlateAuctionStatus.CANCELLED;
      expect(await service.sendDueAuctionReminders()).toBe(0);
      expect(reminders.rows[0].sentAt).not.toBeNull();
      expect(notif.crownAuctionReminder).not.toHaveBeenCalled();
    });
  });
});
