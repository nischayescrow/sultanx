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

  it('admin credit (MF1): source admin, audited once, a retry is a replay', async () => {
    const { service, state, audit } = world();
    const body = {
      user_id: USER,
      currency: WalletCurrency.RG,
      amount: 50,
      reason: 'store outage refund',
      idempotency_key: 'tkt-000123',
    };
    const first = await service.adminCredit(body, 'admin-1');
    expect(first).toMatchObject({ amount: 50, idempotentReplay: false });
    expect(state.rows[0]).toMatchObject({
      source: WalletSource.ADMIN,
      idempotencyKey: 'admin:tkt-000123',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: `wallet:${USER}:RG`,
        reason: 'store outage refund',
      }),
    );
    const again = await service.adminCredit(body, 'admin-1');
    expect(again.idempotentReplay).toBe(true);
    expect(state.rows).toHaveLength(1);
    expect(audit.record).toHaveBeenCalledTimes(1);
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

  it('cap 29/30 + 3 → grants 1 (cap counts base RC)', async () => {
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
      base: 1,
      granted: 1,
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
      transactionId: null,
      capped: true,
    });
    expect(state.balances.get(USER)!.RC).toBe(30);
    expect(state.rows.at(-1)).toMatchObject({
      capKey: 'club_rc',
      base: 1,
      amount: 1,
    });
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
