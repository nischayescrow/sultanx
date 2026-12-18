import { BadRequestException, Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import type { ProsperityRate } from '../config/prosperity.service';
import { DailyCounterRepository } from './repositories/daily-counter.repository';
import { LedgerPolicyException } from './ledger-policy';
import { RC_EARNED_COUNTER, WalletService } from './wallet.service';
import { ECONOMY_DEFAULTS } from '../config/keys/economy.schema';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
  WalletTrxnDirection,
} from './types/wallet.type';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const USER = new Types.ObjectId().toString();
const OTHER = new Types.ObjectId().toString();

type Row = Record<string, unknown> & {
  _id: Types.ObjectId;
  userId: string;
  currency: LedgerAsset;
  direction: WalletTrxnDirection;
  amount: number;
  idempotencyKey?: string;
};

/**
 * In-memory Mongo stand-ins with the same semantics the service relies on:
 * unique idempotency keys, compare-and-set counters, and all-or-nothing
 * transactions (state snapshot restored on throw).
 */
function world() {
  const state = {
    rows: [] as Row[],
    balances: new Map<string, { RC: number; RG: number; LXP: number }>([
      [USER, { RC: 0, RG: 0, LXP: 0 }],
      [OTHER, { RC: 0, RG: 0, LXP: 0 }],
    ]),
    counters: new Map<string, { count: number }>(),
  };
  const snapshot = () => ({
    rows: state.rows.map((r) => ({ ...r })),
    balances: new Map([...state.balances].map(([k, v]) => [k, { ...v }])),
    counters: new Map([...state.counters].map(([k, v]) => [k, { ...v }])),
  });
  const restore = (s: ReturnType<typeof snapshot>) => {
    state.rows = s.rows;
    state.balances = s.balances;
    state.counters = s.counters;
  };

  const ledgerRepo = {
    failNextCreate: false,
    findByIdempotencyKey: jest.fn(async (key: string) => {
      await tick();
      return state.rows.find((r) => r.idempotencyKey === key) ?? null;
    }),
    create: jest.fn(async (data: Omit<Row, '_id'>) => {
      await tick();
      if (ledgerRepo.failNextCreate) {
        ledgerRepo.failNextCreate = false;
        throw new Error('insert failed');
      }
      if (
        data.idempotencyKey &&
        state.rows.some((r) => r.idempotencyKey === data.idempotencyKey)
      ) {
        throw Object.assign(new Error('E11000'), { code: 11000 });
      }
      const row: Row = {
        ...data,
        _id: new Types.ObjectId(),
        createdAt: new Date(),
      };
      state.rows.push(row);
      return { ...row, toObject: () => ({ ...row }) };
    }),
    runInTransaction: jest.fn(async <T>(fn: (s: unknown) => Promise<T>) => {
      const saved = snapshot();
      try {
        return await fn({ fake: 'session' });
      } catch (err) {
        restore(saved);
        throw err;
      }
    }),
  };

  const key = (f: { key: string; userId: unknown; dayKey: string }) =>
    `${f.key}|${String(f.userId)}|${f.dayKey}`;
  const query = <T>(fn: () => T) => {
    const q = {
      session: () => q,
      lean: async () => {
        await tick();
        return fn();
      },
    };
    return q;
  };
  const counterModel = {
    updateOne: async (
      f: { key: string; userId: unknown; dayKey: string },
      u: { $setOnInsert?: unknown; $inc?: { count: number } },
    ) => {
      await tick();
      if (u.$setOnInsert && !state.counters.has(key(f))) {
        state.counters.set(key(f), { count: 0 });
      }
      if (u.$inc) state.counters.get(key(f))!.count += u.$inc.count;
    },
    findOne: (f: { key: string; userId: unknown; dayKey: string }) =>
      query(() => {
        const doc = state.counters.get(key(f));
        return doc ? { count: doc.count } : null;
      }),
    findOneAndUpdate: (
      f: { key: string; userId: unknown; dayKey: string; count: number },
      u: { $inc: { count: number } },
    ) =>
      query(() => {
        const doc = state.counters.get(key(f));
        if (!doc || doc.count !== f.count) return null;
        doc.count += u.$inc.count;
        return { count: doc.count };
      }),
  };
  const counters = new DailyCounterRepository(counterModel as never);

  const userService = {
    adjustWalletCurrency: jest.fn(
      async (userId: string, cur: 'RC' | 'RG' | 'LXP', delta: number) => {
        await tick();
        const b = state.balances.get(userId);
        if (!b || b[cur] + delta < 0) return null;
        const balanceBefore = b[cur];
        b[cur] += delta;
        return { balanceBefore, balanceAfter: b[cur] };
      },
    ),
    syncCanonicalUserCache: jest.fn(async () => undefined),
    applyLevelUpsAfterXpGrant: jest.fn(async () => undefined),
    getWalletBalances: jest.fn(),
  };

  const rate: { value: ProsperityRate } = {
    value: { index: 1, index_bp: 10_000, fine_tune_bp: 10_000 },
  };
  const prosperity = { indexFor: jest.fn(async () => rate.value) };

  const clock = new ClockService();
  const now = { value: new Date('2026-10-19T09:00:00Z') };
  jest.spyOn(clock, 'now').mockImplementation(() => now.value);

  const economy = { ...ECONOMY_DEFAULTS };
  const config = { get: jest.fn(async () => economy) };
  const analytics = { emit: jest.fn() };
  const audit = { record: jest.fn(async () => undefined) };

  const service = new WalletService(
    userService as never,
    ledgerRepo as never,
    counters,
    prosperity as never,
    clock,
    config as never,
    analytics as never,
    audit as never,
  );
  return {
    service,
    audit,
    state,
    ledgerRepo,
    userService,
    prosperity,
    rate,
    now,
    economy,
    analytics,
  };
}

const grant = (over: Partial<Parameters<WalletService['grant']>[0]> = {}) => ({
  userId: USER,
  asset: LedgerAsset.RC,
  amount: 18,
  source: WalletSource.MATCH,
  idempotencyKey: `m:${Math.random()}`,
  ...over,
});

describe('Unified ledger (WalletService.grant)', () => {
  const prevTx = process.env.MONGO_TRANSACTIONS;
  afterEach(() => {
    process.env.MONGO_TRANSACTIONS = prevTx;
    jest.restoreAllMocks();
  });

  it('replays the same transaction for the same idempotency key', async () => {
    const { service, state } = world();
    const first = await service.grant(grant({ idempotencyKey: 'm:1:u:RC' }));
    const again = await service.grant(grant({ idempotencyKey: 'm:1:u:RC' }));

    expect(again.transactionId).toBe(first.transactionId);
    expect(again.idempotentReplay).toBe(true);
    expect(first.idempotentReplay).toBe(false);
    expect(state.rows).toHaveLength(1);
    expect(state.balances.get(USER)!.RC).toBe(18);
  });

  describe('a correction of an earlier grant (BF73)', () => {
    const fix = (over: Parameters<typeof grant>[0] = {}) =>
      grant({
        amount: 6,
        atIndex: { index: 1.2, granted: 7 },
        idempotencyKey: 'm:1:u:RC:corrected',
        ...over,
      });

    it('adds exactly the RC worked out at the old index, not at today’s', async () => {
      const { service, state, rate } = world();
      rate.value = { index: 2, index_bp: 20_000, fine_tune_bp: 10_000 };
      expect((await service.grant(fix())).granted).toBe(7);
      expect(state.balances.get(USER)!.RC).toBe(7);
      expect(state.rows[0]).toMatchObject({ amount: 7, source: 'match' });
      expect((await service.grant(fix())).idempotentReplay).toBe(true);
      expect(state.balances.get(USER)!.RC).toBe(7);
    });

    it('is for whole RC only', async () => {
      const { service, state } = world();
      for (const over of [
        { asset: LedgerAsset.LXP },
        { atIndex: { index: 1.2, granted: 7.5 } },
        { atIndex: { index: 1.2, granted: -1 } },
        { atIndex: { index: 0, granted: 7 } },
      ])
        await expect(service.grant(fix(over))).rejects.toThrow(
          BadRequestException,
        );
      expect(state.rows).toHaveLength(0);
    });

    it('a purchase still never credits RC', async () => {
      const { service, state } = world();
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      await expect(
        service.grant(fix({ source: WalletSource.IAP })),
      ).rejects.toBeInstanceOf(LedgerPolicyException);
      expect(state.rows).toHaveLength(0);
    });
  });

  it('refuses a replayed key that belongs to another player', async () => {
    const { service } = world();
    await service.grant(grant({ idempotencyKey: 'k' }));
    await expect(
      service.grant(grant({ idempotencyKey: 'k', userId: OTHER })),
    ).rejects.toThrow('Idempotency key already used!');
  });

  it.each([
    WalletSource.IAP,
    WalletSource.STORE,
    WalletSource.SUBSCRIPTION,
    WalletSource.VAULT,
    WalletSource.BUNDLE,
    WalletSource.PROMO,
  ])(
    'RC from %s throws, raises SEV1_RC_FROM_PURCHASE and writes nothing',
    async (source) => {
      const { service, state, ledgerRepo } = world();
      const alarm = jest.spyOn(Logger.prototype, 'error').mockImplementation();

      const err = await service
        .grant(grant({ source }))
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(LedgerPolicyException);
      expect((err as LedgerPolicyException).code).toBe('SEV1_RC_FROM_PURCHASE');
      expect(alarm).toHaveBeenCalledWith(
        expect.stringContaining('SEV1_RC_FROM_PURCHASE'),
      );
      expect(state.rows).toHaveLength(0);
      expect(ledgerRepo.findByIdempotencyKey).not.toHaveBeenCalled();
      expect(state.balances.get(USER)!.RC).toBe(0);
    },
  );

  it('the legacy applyCredit path refuses RC from IAP too', async () => {
    const { service, state } = world();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await expect(
      service.applyCredit({
        userId: USER,
        currency: WalletCurrency.RC,
        amount: 100,
        source: WalletSource.IAP,
      }),
    ).rejects.toMatchObject({ code: 'SEV1_RC_FROM_PURCHASE' });
    expect(state.rows).toHaveLength(0);
  });

  it('admin credit (source admin): a retry with the same key is a replay', async () => {
    // M26d / Maulik §87: the admin route is now an alias of the test-account
    // gift (QaTestAccountService); the ledger part stays the same.
    const { service, state } = world();
    const params = {
      userId: USER,
      currency: WalletCurrency.RG,
      amount: 50,
      source: WalletSource.ADMIN,
      referenceType: 'test_gift',
      idempotencyKey: 'test_gift:tkt-000123:RG',
      meta: { reason: 'store outage refund', actorId: 'admin-1' },
    };
    const first = await service.applyCredit(params);
    expect(first).toMatchObject({ amount: 50, idempotentReplay: false });
    expect(state.rows[0]).toMatchObject({
      source: WalletSource.ADMIN,
      idempotencyKey: 'test_gift:tkt-000123:RG',
    });
    const again = await service.applyCredit(params);
    expect(again.idempotentReplay).toBe(true);
    expect(state.rows).toHaveLength(1);
  });

  it('RG from a match throws (RG is purchase-only)', async () => {
    const { service, state } = world();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await expect(
      service.grant(
        grant({ asset: LedgerAsset.RG, source: WalletSource.MATCH }),
      ),
    ).rejects.toMatchObject({ code: 'RG_FROM_EARN_SOURCE' });
    expect(state.rows).toHaveLength(0);

    await service.grant(
      grant({ asset: LedgerAsset.RG, source: WalletSource.IAP, amount: 550 }),
    );
    expect(state.balances.get(USER)!.RG).toBe(550);
  });

  it('applies the Prosperity Index to RC: base 18 × 1.10 → 19', async () => {
    const { service, state, rate, prosperity } = world();
    rate.value = { index: 1.1, index_bp: 11_000, fine_tune_bp: 10_000 };

    const res = await service.grant(grant({ amount: 18 }));

    expect(res).toMatchObject({ base: 18, granted: 19, prosperityIndex: 1.1 });
    expect(prosperity.indexFor).toHaveBeenCalledWith('match', expect.any(Date));
    expect(state.rows[0]).toMatchObject({
      currency: 'RC',
      amount: 19,
      base: 18,
      prosperityIndex: 1.1,
      dayKey: '2026-10-19',
      balanceBefore: 0,
      balanceAfter: 19,
    });
  });

  it('does not apply the index to Cup, refund or admin RC', async () => {
    const { service, rate, prosperity } = world();
    rate.value = { index: 1.1, index_bp: 11_000, fine_tune_bp: 10_000 };
    const res = await service.grant(
      grant({ source: WalletSource.CUP, amount: 100 }),
    );
    expect(res).toMatchObject({ granted: 100, prosperityIndex: null });
    expect(prosperity.indexFor).not.toHaveBeenCalled();
  });

  it('cap 29/30 + 3 → grants 1 (cap counts RC paid)', async () => {
    const { service, state } = world();
    for (let i = 0; i < 29; i++) {
      await service.grantCapped(
        grant({
          amount: 1,
          source: WalletSource.CLUB_CHALLENGE,
          capKey: 'club_rc',
          cap: 30,
        }) as never,
      );
    }
    const res = await service.grantCapped({
      ...grant({ amount: 3, source: WalletSource.CLUB_CHALLENGE }),
      capKey: 'club_rc',
      cap: 30,
    });

    expect(res).toMatchObject({
      base: 3,
      granted: 1,
      counted: 1,
      cut: true,
      today: 30,
      capped: true,
      cap: 30,
    });
    const after = await service.grantCapped({
      ...grant({ amount: 2, source: WalletSource.CLUB_CHALLENGE }),
      capKey: 'club_rc',
      cap: 30,
    });
    expect(after).toMatchObject({
      granted: 0,
      counted: 0,
      transactionId: null,
      capped: true,
    });
    expect(state.balances.get(USER)!.RC).toBe(30);
    expect(state.rows.at(-1)).toMatchObject({
      capKey: 'club_rc',
      base: 3,
      amount: 1,
      meta: expect.objectContaining({ cap_cut: true }),
    });
  });

  describe('BF28 · Drift Club #9: the 30 RC/day cap counts RC paid (after the Index)', () => {
    const club = (amount: number, key: string) => ({
      ...grant({
        amount,
        source: WalletSource.CLUB_CHALLENGE,
        idempotencyKey: key,
      }),
      capKey: 'club_rc',
      cap: 30,
    });

    /** Brings today's counted RC to `paid` with 1 RC prizes at ×1.00. */
    async function fillTo(
      service: WalletService,
      rate: { value: ProsperityRate },
      paid: number,
    ) {
      const saved = rate.value;
      rate.value = { index: 1, index_bp: 10_000, fine_tune_bp: 10_000 };
      for (let i = 0; i < paid; i++) {
        await service.grantCapped(club(1, `f:${i}`));
      }
      rate.value = saved;
    }

    it.each([
      // [RC paid so far, prize, paid now, today after, cut]
      [27, 3, 3, 30, false],
      [29, 3, 1, 30, true],
      [30, 3, 0, 30, true],
    ])(
      'at ×1.00: %p paid + a %p RC prize → pays %p, today %p',
      async (before, prize, paid, today, cut) => {
        const { service, rate } = world();
        await fillTo(service, rate, before);
        const res = await service.grantCapped(club(prize, 'x'));
        expect(res).toMatchObject({ granted: paid, counted: paid, today, cut });
      },
    );

    it('31 is never reached: a 3 RC prize at 29 pays 1, the next pays 0', async () => {
      const { service, state, rate } = world();
      await fillTo(service, rate, 29);
      const a = await service.grantCapped(club(3, 'a'));
      const b = await service.grantCapped(club(3, 'b'));
      expect([a.granted, b.granted]).toEqual([1, 0]);
      expect(b.today).toBe(30);
      expect(state.balances.get(USER)!.RC).toBe(30);
    });

    it('×1.50: the counter moves by RC paid, not base (3 RC prize → 4 paid, 4 counted)', async () => {
      const { service, rate } = world();
      rate.value = { index: 1.5, index_bp: 15_000, fine_tune_bp: 10_000 };
      const res = await service.grantCapped(club(3, 'p'));
      expect(res).toMatchObject({
        base: 3,
        granted: 4,
        counted: 4,
        today: 4,
        cut: false,
        prosperityIndex: 1.5,
      });
    });

    it('×1.50 with 29 RC paid today: a 3 RC prize (4 paid) pays 1, today 30', async () => {
      const { service, rate } = world();
      rate.value = { index: 1.5, index_bp: 15_000, fine_tune_bp: 10_000 };
      await fillTo(service, rate, 29);
      const res = await service.grantCapped(club(3, 'q'));
      expect(res).toMatchObject({
        granted: 1,
        counted: 1,
        today: 30,
        cut: true,
      });
    });

    it('×0.80 with 28 RC paid today: a 3 RC prize pays 2 and fits (today 30)', async () => {
      const { service, rate } = world();
      rate.value = { index: 0.8, index_bp: 8_000, fine_tune_bp: 10_000 };
      await fillTo(service, rate, 28);
      const res = await service.grantCapped(club(3, 'r'));
      expect(res).toMatchObject({
        granted: 2,
        counted: 2,
        today: 30,
        cut: false,
      });
    });

    it('resets at midnight Asia/Riyadh with no rollover', async () => {
      const { service, rate, now } = world();
      // 23:59 Riyadh = 20:59 UTC.
      now.value = new Date('2026-10-19T20:59:00Z');
      await fillTo(service, rate, 30);
      expect((await service.grantCapped(club(3, 'late'))).granted).toBe(0);
      // 00:00 Riyadh the next day: a fresh 30, nothing carried over.
      now.value = new Date('2026-10-19T21:00:00Z');
      const res = await service.grantCapped(club(3, 'next'));
      expect(res).toMatchObject({ granted: 3, today: 3 });
      expect(await service.dailyCounter('club_rc', USER)).toBe(3);
    });

    it('an LXP cap still counts base LXP (Training 150 LXP unchanged)', async () => {
      const { service } = world();
      const res = await service.grantCapped({
        ...grant({
          asset: LedgerAsset.LXP,
          amount: 40,
          source: WalletSource.TRAINING,
          multiplier: 2,
        }),
        capKey: 'training_lxp',
        cap: 150,
      });
      expect(res).toMatchObject({
        base: 40,
        granted: 80,
        counted: 40,
        today: 40,
      });
    });
  });

  describe('BF28 · Tycoon #13: the Index on each Income line, each rounded down', () => {
    it('×1.05: Duel 18 → 18 + Base pay 10 → 10 = 28 RC, not 29', async () => {
      const { service, state, rate } = world();
      rate.value = { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 };
      const res = await service.grant(grant({ amount: 28, lines: [18, 10] }));
      expect(res).toMatchObject({
        base: 28,
        granted: 28,
        linesGranted: [18, 10],
        prosperityIndex: 1.05,
      });
      expect(state.rows[0]).toMatchObject({
        amount: 28,
        base: 28,
        meta: expect.objectContaining({
          lines: [18, 10],
          lines_paid: [18, 10],
        }),
      });
      // Without lines the whole amount is one line: floor(28 × 1.05) = 29.
      const one = await service.grant(grant({ amount: 28 }));
      expect(one.granted).toBe(29);
    });

    it('×1.25: 17 → 21 + 10 → 12 = 33', async () => {
      const { service, rate } = world();
      rate.value = { index: 1.25, index_bp: 12_500, fine_tune_bp: 10_000 };
      const res = await service.grant(grant({ amount: 27, lines: [17, 10] }));
      expect(res).toMatchObject({ granted: 33, linesGranted: [21, 12] });
    });

    it('a replay returns the same per-line amounts', async () => {
      const { service, rate } = world();
      rate.value = { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 };
      const params = grant({
        amount: 28,
        lines: [18, 10],
        idempotencyKey: 'm:L',
      });
      await service.grant(params);
      const again = await service.grant(params);
      expect(again).toMatchObject({
        idempotentReplay: true,
        granted: 28,
        linesGranted: [18, 10],
      });
    });

    it('refuses lines that do not add up to the amount, or on a non-RC asset', async () => {
      const { service } = world();
      await expect(
        service.grant(grant({ amount: 28, lines: [18, 9] })),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.grant(
          grant({ asset: LedgerAsset.LXP, amount: 28, lines: [18, 10] }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each([
      [WalletSource.MISSION, 'mission'],
      [WalletSource.DAILY_BONUS, 'daily_bonus'],
      [WalletSource.CLUB_CHALLENGE, 'club_challenge'],
      [WalletSource.MILESTONE, 'milestone'],
    ])(
      '%s RC is one Income line: floor(base × Index) (×1.05: 150 → 157)',
      async (source, prosperitySource) => {
        const { service, rate, prosperity } = world();
        rate.value = { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 };
        const res = await service.grant(grant({ amount: 150, source }));
        expect(res).toMatchObject({ base: 150, granted: 157 });
        expect(prosperity.indexFor).toHaveBeenCalledWith(
          prosperitySource,
          expect.any(Date),
        );
      },
    );
  });

  it.each([
    ['without', 'false'],
    ['with', 'true'],
  ])(
    '20 parallel capped grants never exceed the cap (%s transactions)',
    async (_label, tx) => {
      process.env.MONGO_TRANSACTIONS = tx;
      const { service, state } = world();
      const results = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          service.grantCapped({
            ...grant({
              amount: 2,
              source: WalletSource.CLUB_CHALLENGE,
              idempotencyKey: `c:${i}`,
            }),
            capKey: 'club_rc',
            cap: 30,
          }),
        ),
      );
      const total = results.reduce((sum, r) => sum + r.granted, 0);
      expect(total).toBe(30);
      expect(state.balances.get(USER)!.RC).toBe(30);
      expect(state.rows.reduce((sum, r) => sum + r.amount, 0)).toBe(30);
      // The cap counter and the daily RC total (B5) both end at 30.
      expect([...state.counters.values()].map((c) => c.count)).toEqual([
        30, 30,
      ]);
    },
  );

  it('rolls back balance, counter and row together when the insert fails in a transaction', async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    const { service, state, ledgerRepo } = world();
    ledgerRepo.failNextCreate = true;
    await expect(
      service.grantCapped({
        ...grant({ amount: 3, source: WalletSource.CLUB_CHALLENGE }),
        capKey: 'club_rc',
        cap: 30,
      }),
    ).rejects.toThrow('insert failed');
    expect(state.rows).toHaveLength(0);
    expect(state.balances.get(USER)!.RC).toBe(0);
    expect([...state.counters.values()].map((c) => c.count)).toEqual([]);
  });

  it('undoes the projection and gives the cap back when the insert fails without transactions', async () => {
    process.env.MONGO_TRANSACTIONS = 'false';
    const { service, state, ledgerRepo } = world();
    ledgerRepo.failNextCreate = true;
    await expect(
      service.grantCapped({
        ...grant({ amount: 3, source: WalletSource.CLUB_CHALLENGE }),
        capKey: 'club_rc',
        cap: 30,
      }),
    ).rejects.toThrow('insert failed');
    expect(state.balances.get(USER)!.RC).toBe(0);
    expect([...state.counters.values()].map((c) => c.count)).toEqual([0]);
  });

  it('projects LXP onto totalXp with one boost, never RXP or BPXP', async () => {
    const { service, state, userService } = world();
    await service.grant(
      grant({ asset: LedgerAsset.LXP, amount: 93, multiplier: 1.5 }),
    );
    await service.grant(grant({ asset: LedgerAsset.RXP, amount: 56 }));
    await service.grant(
      grant({
        asset: LedgerAsset.BPXP,
        amount: 145,
        source: WalletSource.MISSION,
        passId: '2026-11',
      }),
    );

    expect(state.balances.get(USER)!.LXP).toBe(139);
    expect(userService.applyLevelUpsAfterXpGrant).toHaveBeenCalledWith(USER);
    expect(
      state.rows.map((r) => [r.currency, r.amount, r.balanceAfter]),
    ).toEqual([
      ['LXP', 139, 139],
      ['RXP', 56, null],
      ['BPXP', 145, null],
    ]);
    expect(state.rows[2]).toMatchObject({ passId: '2026-11' });
  });

  it('refuses a boost on RC and a multiplier outside 1–10 on LXP', async () => {
    const { service } = world();
    jest.spyOn(Logger.prototype, 'error').mockImplementation();
    await expect(service.grant(grant({ multiplier: 2 }))).rejects.toMatchObject(
      {
        code: 'SEV1_RC_BOOST',
      },
    );
    await expect(
      service.grant(grant({ asset: LedgerAsset.LXP, multiplier: 11 })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('joins the caller transaction when a session is passed', async () => {
    const { service, ledgerRepo, userService } = world();
    const session = { caller: true } as never;
    await service.grant(grant({ asset: LedgerAsset.LXP, amount: 10 }), session);

    expect(ledgerRepo.runInTransaction).not.toHaveBeenCalled();
    expect(ledgerRepo.create).toHaveBeenCalledWith(expect.anything(), session);
    expect(userService.adjustWalletCurrency).toHaveBeenCalledWith(
      USER,
      'LXP',
      10,
      session,
    );
    // Post-commit work is the caller's.
    expect(userService.applyLevelUpsAfterXpGrant).not.toHaveBeenCalled();
    await service.afterGrantCommit(USER, [LedgerAsset.LXP]);
    expect(userService.applyLevelUpsAfterXpGrant).toHaveBeenCalledWith(USER);
  });

  it('keeps every projected balance equal to the sum of its ledger rows (property)', async () => {
    let seed = 42;
    const rand = (n: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31;
      return seed % n;
    };
    for (let run = 0; run < 5; run++) {
      const { service, state, rate } = world();
      jest.spyOn(Logger.prototype, 'error').mockImplementation();
      for (let step = 0; step < 60; step++) {
        const pick = rand(6);
        rate.value = [
          { index: 1, index_bp: 10_000, fine_tune_bp: 10_000 },
          { index: 1.05, index_bp: 10_500, fine_tune_bp: 10_000 },
          { index: 0.95, index_bp: 9_500, fine_tune_bp: 11_000 },
        ][rand(3)];
        const key = `p:${run}:${step}`;
        const amount = rand(40);
        try {
          if (pick === 0)
            await service.grant(grant({ amount, idempotencyKey: key }));
          if (pick === 1) {
            await service.grantCapped({
              ...grant({
                amount,
                source: WalletSource.CLUB_CHALLENGE,
                idempotencyKey: key,
              }),
              capKey: 'club_rc',
              cap: 30,
            });
          }
          if (pick === 2)
            await service.grant(
              grant({ asset: LedgerAsset.LXP, amount, idempotencyKey: key }),
            );
          if (pick === 3) {
            await service.applyDebit({
              userId: USER,
              currency: WalletCurrency.RC,
              amount: Math.max(1, amount),
              source: WalletSource.STORE,
              idempotencyKey: key,
            });
          }
          if (pick === 4)
            await service.grant(
              grant({ idempotencyKey: `p:${run}:${rand(step + 1)}` }),
            );
          if (pick === 5)
            await service.grant(
              grant({ source: WalletSource.IAP, idempotencyKey: key }),
            );
        } catch {
          // Overdraws and refused purchases are part of the walk.
        }
      }
      const sum = (asset: LedgerAsset) =>
        state.rows
          .filter((r) => r.userId === USER && r.currency === asset)
          .reduce(
            (s, r) =>
              s +
              (r.direction === WalletTrxnDirection.CREDIT
                ? r.amount
                : -r.amount),
            0,
          );
      expect(state.balances.get(USER)!.RC).toBe(sum(LedgerAsset.RC));
      expect(state.balances.get(USER)!.LXP).toBe(sum(LedgerAsset.LXP));
    }
  });
});

/** rc_daily_alert events only (RC grants also send currency_earn, Q11). */
const alerts = (a: { emit: jest.Mock }) =>
  a.emit.mock.calls.filter(
    (c: [{ name: string }]) => c[0].name === 'rc_daily_alert',
  );

describe('Daily RC total and alert (B5)', () => {
  const prevTx = process.env.MONGO_TRANSACTIONS;
  afterEach(() => {
    process.env.MONGO_TRANSACTIONS = prevTx;
    jest.restoreAllMocks();
  });

  const rcToday = (
    state: ReturnType<typeof world>['state'],
    dayKey = '2026-10-19',
  ) => state.counters.get(`${RC_EARNED_COUNTER}|${USER}|${dayKey}`)?.count ?? 0;

  it('counts RC credited per Riyadh day, after the Prosperity Index', async () => {
    const { service, state, rate } = world();
    rate.value = { index: 1.1, index_bp: 11_000, fine_tune_bp: 10_000 };
    await service.grant(grant({ amount: 20 }));
    await service.grant(grant({ amount: 10, source: WalletSource.MISSION }));
    // LXP and RG do not count.
    await service.grant(
      grant({ asset: LedgerAsset.LXP, source: WalletSource.MATCH }),
    );
    expect(rcToday(state)).toBe(22 + 11);
  });

  it('does not count an idempotent replay twice', async () => {
    const { service, state } = world();
    await service.grant(grant({ amount: 50, idempotencyKey: 'k:1' }));
    await service.grant(grant({ amount: 50, idempotencyKey: 'k:1' }));
    expect(rcToday(state)).toBe(50);
  });

  it('fires rc_daily_alert at 361 RC/day, not at 360', async () => {
    const { service, analytics } = world();
    await service.grant(grant({ amount: 300 }));
    await service.grant(grant({ amount: 60 }));
    expect(alerts(analytics)).toHaveLength(0);

    await service.grant(grant({ amount: 1, source: WalletSource.MISSION }));
    expect(alerts(analytics)).toHaveLength(1);
    expect(analytics.emit).toHaveBeenCalledWith({
      name: 'rc_daily_alert',
      userId: USER,
      params: {
        day_key: '2026-10-19',
        rc_today: 361,
        threshold: 360,
        source: WalletSource.MISSION,
      },
    });
  });

  it('fires once per player per day and again on the next Riyadh day', async () => {
    const { service, analytics, now, state } = world();
    await service.grant(grant({ amount: 400 }));
    await service.grant(grant({ amount: 50 }));
    expect(alerts(analytics)).toHaveLength(1);

    // 21:00 UTC = 00:00 Riyadh on the 20th.
    now.value = new Date('2026-10-19T21:00:00Z');
    await service.grant(grant({ amount: 100 }));
    expect(rcToday(state, '2026-10-20')).toBe(100);
    expect(alerts(analytics)).toHaveLength(1);
    await service.grant(grant({ amount: 300 }));
    expect(alerts(analytics)).toHaveLength(2);
  });

  it('reads the threshold from economy.rc_daily_alert', async () => {
    const { service, analytics, economy } = world();
    economy.rc_daily_alert = 100;
    await service.grant(grant({ amount: 101 }));
    expect(alerts(analytics)).toHaveLength(1);
  });

  it('rolls the daily total back with a failed transaction', async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    const { service, state, ledgerRepo } = world();
    await service.grant(grant({ amount: 30 }));
    ledgerRepo.failNextCreate = true;
    await expect(service.grant(grant({ amount: 30 }))).rejects.toThrow();
    expect(rcToday(state)).toBe(30);
  });
});

describe('EV-004 currency_earn for RC (Maulik §53 Q11)', () => {
  const prevTx = process.env.MONGO_TRANSACTIONS;
  afterEach(() => {
    process.env.MONGO_TRANSACTIONS = prevTx;
  });
  const earns = (a: { emit: jest.Mock }) =>
    a.emit.mock.calls
      .map((c: [{ name: string; params: Record<string, unknown> }]) => c[0])
      .filter((e: { name: string }) => e.name === 'currency_earn');

  it.each([
    [WalletSource.MATCH, 'race_income'],
    [WalletSource.MISSION, 'contracts'],
    [WalletSource.DAILY_BONUS, 'daily_bonus'],
    [WalletSource.CLUB_CHALLENGE, 'challenge_prizes'],
    [WalletSource.MILESTONE, 'milestone_rewards'],
    [WalletSource.CUP, 'tournament_prizes'],
    [WalletSource.LIVE_EVENT, 'other'],
  ])(
    'one event per new RC grant: %s → %s, balance from the same write',
    async (source, gdd) => {
      const { service, analytics, state } = world();
      const res = await service.grant(
        grant({ amount: 40, source, referenceId: 'ref1' }),
      );
      expect(res.granted).toBeGreaterThan(0);
      const out = earns(analytics);
      expect(out).toHaveLength(1);
      expect(out[0]).toEqual({
        name: 'currency_earn',
        userId: USER,
        params: {
          currency: 'rc',
          source: gdd,
          amount: res.granted,
          balance_after: state.balances.get(USER)!.RC,
          mode: '',
          ref_id: 'ref1',
        },
      });
    },
  );

  it('no event on an idempotent replay, a zero grant or a non-RC asset', async () => {
    const { service, analytics } = world();
    await service.grant(grant({ amount: 50, idempotencyKey: 'k:1' }));
    await service.grant(grant({ amount: 50, idempotencyKey: 'k:1' }));
    await service.grant(grant({ amount: 0 }));
    await service.grant(
      grant({
        asset: LedgerAsset.LXP,
        amount: 100,
        source: WalletSource.MATCH,
      }),
    );
    expect(earns(analytics)).toHaveLength(1);
  });

  it('inside a transaction too: one event after the commit', async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    const { service, analytics, ledgerRepo } = world();
    await service.grant(grant({ amount: 30 }));
    ledgerRepo.failNextCreate = true;
    await expect(service.grant(grant({ amount: 30 }))).rejects.toThrow();
    expect(earns(analytics)).toHaveLength(1);
  });
});
