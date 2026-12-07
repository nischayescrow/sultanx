import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import type { RemoteConfigService } from '../config/config.service';
import {
  DAILY_REWARD_DEFAULTS,
  type DailyRewardConfig,
} from '../config/keys/daily-reward.schema';
import {
  DAILY_REWARD_WEEKS_DEFAULTS,
  type DailyRewardWeeksConfig,
} from '../config/keys/daily-reward-weeks.schema';
import type { WalletService } from '../wallet/wallet.service';
import {
  LedgerAsset,
  type LedgerGrantParams,
  type LedgerGrantResult,
  WalletSource,
} from '../wallet/types/wallet.type';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import type { LxpBoostRepository } from '../lxp-boost/repositories/lxp-boost.repository';
import { InMemoryLxpBoosts } from '../lxp-boost/testing/in-memory-lxp-boost.repo';
import type { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import type { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import type { LocalizationService } from '../localization/localization.service';
import type { ServerAnalyticsService } from '../analytics/server-analytics.service';
import type { RewardProgressService } from './reward-progress.service';
import type { DailyClaimRepository } from './repository/daily-claim.repository';
import { InMemoryDailyClaims } from './testing/in-memory-daily-claims.repo';
import { dailyRentalKey } from './daily-rental.hook';
import { AbHooksService } from '../ab-hooks/ab-hooks.service';
import {
  DAILY_REWARD_LOCKED,
  DAILY_WEEK_STARTED,
  DailyCalendarService,
  dailyBonusKey,
  dailyExclusiveKey,
} from './daily-calendar.service';

/** Riyadh noon on a date of the week Mon 2026-10-19 … Sun 2026-10-25. */
const riyadhNoon = (day: number) =>
  new Date(Date.UTC(2026, 9, 18 + day, 9, 0, 0));

/** A repeat claim the same day: 400 DAILY_REWARD_LOCKED (one claim per day). */
const lockedRepeat = {
  response: { code: DAILY_REWARD_LOCKED },
};

describe('DailyCalendarService (P5.7, T27)', () => {
  const userId = new Types.ObjectId().toString();
  let config: DailyRewardConfig;
  /** BF34a NEW-3: the `store` drop calendar the Day 5 car comes from. */
  let store: { drops: Array<{ at: string; cars: string[] }> };
  let weeks: DailyRewardWeeksConfig;
  let guards: Map<string, (n: unknown, c: unknown, at: Date) => unknown>;
  let claims: InMemoryDailyClaims;
  let boosts: InMemoryLxpBoosts;
  let clock: ClockService;
  let ledger: Map<string, LedgerGrantResult & { params: LedgerGrantParams }>;
  let wallet: { grant: jest.Mock };
  let gameDataTrxn: { grantInventoryCredits: jest.Mock };
  let assetData: { fetchFullDocs: jest.Mock };
  let analytics: { emit: jest.Mock };
  let rewardProgress: { findByUserId: jest.Mock; tryReserveClaim: jest.Mock };
  let service: DailyCalendarService;

  beforeEach(() => {
    config = structuredClone(DAILY_REWARD_DEFAULTS);
    store = { drops: [] };
    weeks = structuredClone(DAILY_REWARD_WEEKS_DEFAULTS);
    guards = new Map();
    claims = new InMemoryDailyClaims();
    boosts = new InMemoryLxpBoosts();
    clock = new ClockService();
    ledger = new Map();
    let txn = 0;
    // Ledger double: idempotent by key; Prosperity index 1.2 on DAILY_BONUS RC.
    wallet = {
      grant: jest.fn((params: LedgerGrantParams) => {
        const hit = ledger.get(params.idempotencyKey);
        if (hit) return Promise.resolve({ ...hit, idempotentReplay: true });
        const result = {
          transactionId: `txn-${++txn}`,
          asset: params.asset,
          base: params.amount,
          granted: Math.floor(params.amount * 1.2),
          prosperityIndex: 1.2,
          idempotentReplay: false,
        };
        ledger.set(params.idempotencyKey, { ...result, params });
        return Promise.resolve(result);
      }),
    };
    gameDataTrxn = {
      grantInventoryCredits: jest.fn().mockResolvedValue(undefined),
    };
    assetData = {
      fetchFullDocs: jest.fn(
        async (refs: { assetType: AssetType; assetId: number }[]) =>
          new Map(
            refs.map((r) => [
              `${r.assetType}:${r.assetId}`,
              {
                _id: new Types.ObjectId(),
                assetName: { en: 'Amber Haze', ar: null },
                assetType: r.assetType,
                assetId: r.assetId,
                description: null,
              },
            ]),
          ),
      ),
    };
    analytics = { emit: jest.fn() };
    rewardProgress = {
      findByUserId: jest.fn().mockRejectedValue(new Error('no legacy row')),
      tryReserveClaim: jest.fn(),
    };

    service = new DailyCalendarService(
      claims as unknown as DailyClaimRepository,
      {
        get: jest.fn((key: string) =>
          Promise.resolve(
            key === 'daily_reward_weeks'
              ? weeks
              : key === 'store'
                ? store
                : config,
          ),
        ),
        registerGuard: jest.fn(
          (key: string, guard: (n: unknown, c: unknown, at: Date) => unknown) =>
            guards.set(key, guard),
        ),
      } as unknown as RemoteConfigService,
      clock,
      wallet as unknown as WalletService,
      new LxpBoostService(boosts as unknown as LxpBoostRepository),
      assetData as unknown as AssetDataService,
      gameDataTrxn as unknown as GameDataTrxnService,
      rewardProgress as unknown as RewardProgressService,
      {
        translateByI18: jest.fn((k: string) => k),
      } as unknown as LocalizationService,
      analytics as unknown as ServerAnalyticsService,
    );
    service.onModuleInit();
  });

  const at = (d: Date) => jest.spyOn(clock, 'now').mockReturnValue(d);
  /** Launch week 1 = the week of Mon 2026-10-19 (the `riyadhNoon` week). */
  const launchThisWeek = () => (weeks.launch_start = '2026-10-19');

  describe('acceptance', () => {
    it('a Monday claim writes one 150 RC row; a repeat is 400 DAILY_REWARD_LOCKED', async () => {
      at(riyadhNoon(1));
      const first = await service.claim(userId, Language.ENGLISH);

      expect(first.day).toBe(1);
      expect(first.rc).toEqual({
        base: 150,
        granted: 180,
        prosperity_index: 1.2,
        transaction_id: 'txn-1',
      });
      expect(first.idempotent_replay).toBe(false);
      expect(wallet.grant).toHaveBeenCalledTimes(1);
      expect(wallet.grant).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          asset: LedgerAsset.RC,
          amount: 150,
          source: WalletSource.DAILY_BONUS,
          idempotencyKey: dailyBonusKey(userId, '2026-10-19'),
        }),
      );

      at(new Date(riyadhNoon(1).getTime() + 3_600_000));
      const again = service.claim(userId, Language.ENGLISH);
      await expect(again).rejects.toBeInstanceOf(BadRequestException);
      await expect(again).rejects.toMatchObject(lockedRepeat);
      expect(wallet.grant).toHaveBeenCalledTimes(1);
      expect(ledger.size).toBe(1);
      expect(claims.rows).toHaveLength(1);
    });

    it('the Tuesday 2× boost ends 2 h after its claim; no RC', async () => {
      const claimAt = new Date('2026-10-20T10:17:42.000Z');
      at(claimAt);
      const res = await service.claim(userId, Language.ENGLISH);

      expect(res.day).toBe(2);
      expect(res.rc).toBeNull();
      expect(wallet.grant).not.toHaveBeenCalled();
      expect(res.lxp_boost).toEqual({
        multiplier: 2,
        starts_at: claimAt.toISOString(),
        ends_at: new Date(claimAt.getTime() + 2 * 3_600_000).toISOString(),
      });
      expect(boosts.rows).toHaveLength(1);
    });
  });

  it('Saturday: 2× LXP for 4 h only, no RC (one reward per day, DR R13)', async () => {
    at(riyadhNoon(6));
    const res = await service.claim(userId, Language.ENGLISH);
    expect(res.rc).toBeNull();
    expect(wallet.grant).not.toHaveBeenCalled();
    expect(res.lxp_boost?.multiplier).toBe(2);
    expect(
      Date.parse(res.lxp_boost!.ends_at) - Date.parse(res.lxp_boost!.starts_at),
    ).toBe(4 * 3_600_000);
  });

  it('only today counts: a claim on Thursday is Thursday, never a missed Wednesday', async () => {
    at(riyadhNoon(4));
    const res = await service.claim(userId, Language.ENGLISH);
    expect(res.day).toBe(4);
    expect(res.rc?.base).toBe(200);
  });

  describe('rotating days', () => {
    it('a week with no items: Wednesday is 400 DAILY_REWARD_LOCKED (fixed days only)', async () => {
      at(riyadhNoon(3));
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject({
        response: expect.objectContaining({ code: DAILY_REWARD_LOCKED }),
      });
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(claims.rows).toHaveLength(0);
    });

    it('a GDD item id without a row is granted from the M15 item master', async () => {
      launchThisWeek();
      at(riyadhNoon(3));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.iso_week).toBe('2026-W43');
      expect(res.item).toMatchObject({
        item_id: 'TRL-020',
        exclusive: false,
        status: 'granted',
      });
      expect(claims.rows[0]).toMatchObject({
        isoWeek: '2026-W43',
        launchWeek: 1,
      });
      expect(gameDataTrxn.grantInventoryCredits).toHaveBeenCalledWith([
        expect.objectContaining({
          assetType: AssetType.DRIFT_TRAIL,
          assetId: 1020,
          grantSource: 'daily',
        }),
      ]);
    });

    it('an item id the catalog does not know is recorded for the backfill', async () => {
      launchThisWeek();
      (weeks.launch_weeks[0].day3 as { item_id: string }).item_id = 'TRL-999';
      at(riyadhNoon(3));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.item).toMatchObject({
        item_id: 'TRL-999',
        status: 'pending_catalog',
      });
      expect(gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    });

    it('a mapped item is granted once, keyed by the claim id', async () => {
      launchThisWeek();
      weeks.launch_weeks[0].day7.asset_ref = {
        asset_type: AssetType.DRIFT_TRAIL,
        asset_id: 21,
      };
      at(riyadhNoon(7));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.item).toMatchObject({
        item_id: 'TRL-021',
        exclusive: true,
        status: 'granted',
        asset_type: AssetType.DRIFT_TRAIL,
        asset_id: 21,
      });
      expect(gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
      const [[payloads]] = gameDataTrxn.grantInventoryCredits.mock.calls as [
        [Array<{ _id: string; assetId: number; quantity: number }>],
      ];
      expect(payloads[0]).toMatchObject({
        _id: res.claim_id,
        assetId: 21,
        quantity: 1,
      });
      expect(claims.rows[0].item?.grantKey).toBe(
        dailyExclusiveKey(userId, 'TRL-021'),
      );

      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject(lockedRepeat);
      expect(gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
    });

    it('a Day 7 exclusive is never granted again (already owned → no second grant)', async () => {
      launchThisWeek();
      weeks.launch_weeks[0].day7.asset_ref = {
        asset_type: AssetType.DRIFT_TRAIL,
        asset_id: 21,
      };
      at(riyadhNoon(7)); // Sun of Launch week 1
      expect((await service.claim(userId, Language.ENGLISH)).item?.status).toBe(
        'granted',
      );

      // A later week that (against the schema) reuses the exclusive.
      weeks.weeks = [{ iso_week: '2026-W52', ...weeks.launch_weeks[0] }].map(
        ({ week: _w, ...rest }) => rest,
      );
      at(new Date(Date.UTC(2026, 11, 27, 9))); // Sun 2026-12-27 (W52)
      const again = await service.claim(userId, Language.ENGLISH);
      expect(again.item).toMatchObject({
        item_id: 'TRL-021',
        exclusive: true,
        status: 'already_owned',
      });
      expect(claims.rows[1].item?.grantKey).toBeUndefined();
      expect(gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
    });

    it('the unique grant key stops a second exclusive grant even if the owned check misses', async () => {
      launchThisWeek();
      at(riyadhNoon(7));
      await service.claim(userId, Language.ENGLISH);
      jest.spyOn(claims, 'hasEarnedItem').mockResolvedValue(false);
      weeks.weeks = [{ iso_week: '2026-W52', ...weeks.launch_weeks[0] }].map(
        ({ week: _w, ...rest }) => rest,
      );
      at(new Date(Date.UTC(2026, 11, 27, 9)));
      const again = await service.claim(userId, Language.ENGLISH);
      expect(again.item?.status).toBe('already_owned');
    });

    it('Launch weeks are used once: the 9th week after launch has no items (no loop)', async () => {
      weeks.launch_start = '2026-08-24'; // week of 2026-10-19 = 9th week
      at(riyadhNoon(5));
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject(lockedRepeat);
      at(riyadhNoon(4));
      expect((await service.claim(userId, Language.ENGLISH)).rc?.base).toBe(
        200,
      );
    });

    it('a live-ops week gives its own items (DR R4)', async () => {
      weeks.weeks = [
        {
          iso_week: '2026-W43',
          day3: {
            item_id: 'TRL-901',
            name: { en: 'Live A', ar: null },
            asset_ref: null,
          },
          day5: { car_id: 'CAR-031', minutes: 45 },
          day7: {
            item_id: 'TRL-903',
            name: { en: 'Live C', ar: null },
            asset_ref: null,
          },
        },
      ];
      at(riyadhNoon(3));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.item).toMatchObject({ item_id: 'TRL-901', name: 'Live A' });
      expect(claims.rows[0].launchWeek).toBeNull();
    });

    it('Day 5: the drop-car rental is recorded once, pending the rental system (M17)', async () => {
      weeks.weeks = [
        {
          iso_week: '2026-W43',
          day3: {
            item_id: 'TRL-901',
            name: { en: 'A', ar: null },
            asset_ref: null,
          },
          day5: { car_id: 'CAR-031', minutes: 45 },
          day7: {
            item_id: 'TRL-903',
            name: { en: 'C', ar: null },
            asset_ref: null,
          },
        },
      ];
      // BF34a NEW-3: the car comes from the week's drop (Thu 22 Oct).
      store.drops = [{ at: '2026-10-22T16:00:00Z', cars: ['CAR-031'] }];
      at(riyadhNoon(5));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res).toMatchObject({
        day: 5,
        rc: null,
        lxp_boost: null,
        item: null,
        rental: {
          car_id: 'CAR-031',
          minutes: 45,
          // Use before the Monday reset: Mon 2026-10-26 00:00 Riyadh.
          use_by: '2026-10-25T21:00:00.000Z',
          status: 'pending_rental_system',
        },
      });
      expect(claims.rows[0].rental?.grantKey).toBe(
        dailyRentalKey(userId, '2026-W43'),
      );
      expect(analytics.emit).toHaveBeenCalledWith(
        expect.objectContaining({
          params: expect.objectContaining({
            day_index: 5,
            reward_type: 'rental',
          }),
        }),
      );
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject(lockedRepeat);
      expect(claims.rows).toHaveLength(1);
    });

    it('Day 5 with the rental system plugged in: granted once with the weekly key', async () => {
      const granter = {
        grant: jest.fn().mockResolvedValue({ rentalId: 'r-1' }),
      };
      (service as unknown as { rentals: unknown }).rentals = granter;
      weeks.weeks = [
        {
          iso_week: '2026-W43',
          day3: {
            item_id: 'TRL-901',
            name: { en: 'A', ar: null },
            asset_ref: null,
          },
          day5: { car_id: 'CAR-031', minutes: 30 },
          day7: {
            item_id: 'TRL-903',
            name: { en: 'C', ar: null },
            asset_ref: null,
          },
        },
      ];
      // BF34a NEW-3: the car comes from the week's drop (Thu 22 Oct).
      store.drops = [{ at: '2026-10-22T16:00:00Z', cars: ['CAR-031'] }];
      at(riyadhNoon(5));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.rental?.status).toBe('granted');
      expect(granter.grant).toHaveBeenCalledTimes(1);
      expect(granter.grant).toHaveBeenCalledWith(
        expect.objectContaining({
          carId: 'CAR-031',
          minutes: 30,
          idempotencyKey: dailyRentalKey(userId, '2026-W43'),
        }),
      );
    });

    it('Day 5 with no drop car set: nothing to claim (400 DAILY_REWARD_LOCKED)', async () => {
      launchThisWeek(); // Launch weeks have no car until live-ops sets one
      at(riyadhNoon(5));
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject(lockedRepeat);
      expect(claims.rows).toHaveLength(0);
    });
  });

  describe('items of a started week are frozen (DR R4)', () => {
    const run = (next: DailyRewardWeeksConfig, current = weeks) =>
      Promise.resolve().then(() =>
        guards.get('daily_reward_weeks')!(next, current, riyadhNoon(3)),
      );

    it('the guard is registered and refuses a change to the current week', async () => {
      expect(guards.has('daily_reward_weeks')).toBe(true);
      const next = structuredClone(weeks);
      next.launch_start = '2026-10-19'; // this week
      await expect(run(next)).rejects.toMatchObject({
        response: expect.objectContaining({ code: DAILY_WEEK_STARTED }),
      });
    });

    it('a future week is fine', async () => {
      const next = structuredClone(weeks);
      next.launch_start = '2026-10-26';
      await expect(run(next)).resolves.toBeUndefined();
    });
  });

  describe('reset at 00:00 Asia/Riyadh (DR R2, fake clock)', () => {
    it('23:59:59 Riyadh is still today; 00:00 is a new claimable day', async () => {
      at(new Date('2026-10-19T20:59:59.000Z')); // Mon 23:59:59 Riyadh
      const mon = await service.claim(userId, Language.ENGLISH);
      expect(mon).toMatchObject({ day: 1, day_key: '2026-10-19' });
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toMatchObject(lockedRepeat);

      at(new Date('2026-10-19T21:00:00.000Z')); // Tue 00:00 Riyadh
      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.today).toBe(2);
      expect(view.reset_at).toBe('2026-10-20T21:00:00.000Z');
      expect(view.days[1].state).toBe('AVAILABLE');
      const tue = await service.claim(userId, Language.ENGLISH);
      expect(tue).toMatchObject({
        day: 2,
        day_key: '2026-10-20',
        idempotent_replay: false,
      });
      expect(claims.rows).toHaveLength(2);
    });

    it('Sunday of Launch week 8 → Monday 00:00 Riyadh is a new week with no loop', async () => {
      weeks.launch_start = '2026-08-31'; // week of 2026-10-19 = Launch week 8
      at(new Date('2026-10-25T20:59:59.000Z')); // Sun 23:59:59 Riyadh
      const sun = await service.claim(userId, Language.ENGLISH);
      expect(sun).toMatchObject({ day: 7, iso_week: '2026-W43' });
      expect(sun.item?.item_id).toBe('PDC-019');

      at(new Date('2026-10-25T21:00:00.000Z')); // Mon 2026-10-26 00:00 Riyadh
      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.today_key).toBe('2026-10-26');
      expect(view).toMatchObject({
        week_start: '2026-10-26',
        iso_week: '2026-W44',
        has_weekly_items: false,
      });
      expect(view.days[2].item).toBeNull();
      expect(view.days[0].state).toBe('AVAILABLE');
    });
  });

  it('parallel claims: one 200, the rest 400; one row, one ledger entry, one EV-011', async () => {
    at(riyadhNoon(1));
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => service.claim(userId, Language.ENGLISH)),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    for (const r of results.filter((x) => x.status === 'rejected')) {
      expect((r as PromiseRejectedResult).reason).toMatchObject(lockedRepeat);
    }
    expect(claims.rows).toHaveLength(1);
    expect(ledger.size).toBe(1);
    expect(analytics.emit).toHaveBeenCalledTimes(1);
  });

  it('EV-011 daily_bonus_claim carries day_index, reward_type and rc', async () => {
    at(riyadhNoon(1));
    await service.claim(userId, Language.ENGLISH);
    expect(analytics.emit).toHaveBeenCalledWith({
      name: 'daily_bonus_claim',
      userId,
      params: { day_index: 1, reward_type: 'rc', rc: 180 },
    });
  });

  it('first_claim is true only on the first-ever claim (FTU-06)', async () => {
    at(riyadhNoon(1));
    expect((await service.claim(userId, Language.ENGLISH)).first_claim).toBe(
      true,
    );
    at(riyadhNoon(2));
    expect((await service.claim(userId, Language.ENGLISH)).first_claim).toBe(
      false,
    );
  });

  it('marks the legacy bit-mask for the shipped client (best effort)', async () => {
    rewardProgress.findByUserId.mockResolvedValueOnce({
      data: { _id: 'p1', currentDay: 3 },
    });
    at(riyadhNoon(1));
    await service.claim(userId, Language.ENGLISH);
    expect(rewardProgress.tryReserveClaim).toHaveBeenCalledWith(
      'p1',
      expect.objectContaining({ isBumper: false, day: 3 }),
    );
  });

  describe('calendar (LOB-03)', () => {
    it('Wednesday: Mon CLAIMED, Tue MISSED, Wed LOCKED (no items), Thu TOMORROW', async () => {
      at(riyadhNoon(1));
      await service.claim(userId, Language.ENGLISH);
      at(riyadhNoon(3));

      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.today).toBe(3);
      expect(view).toMatchObject({
        week_start: '2026-10-19',
        iso_week: '2026-W43',
        has_weekly_items: false,
      });
      expect(view.first_claim_done).toBe(true);
      expect(view.reset_at).toBe('2026-10-21T21:00:00.000Z');
      expect(view.days.map((d) => d.state)).toEqual([
        'CLAIMED',
        'MISSED',
        'LOCKED',
        'TOMORROW',
        'LOCKED',
        'LOCKED',
        'LOCKED',
      ]);
      expect(view.days[0].claim_id).not.toBeNull();
      expect(view.days[5]).toMatchObject({
        rc: null,
        lxp_boost: { multiplier: 2, duration_s: 14_400 },
      });
      expect(view.days[4]).toMatchObject({ item: null, rental: null });
    });

    it('today is AVAILABLE with its item; the active boost is reported', async () => {
      launchThisWeek();
      at(new Date('2026-10-20T20:00:00Z')); // Tue 23:00 Riyadh: boost to Wed 01:00
      await service.claim(userId, Language.ENGLISH);
      at(new Date('2026-10-20T21:30:00Z')); // Wed 00:30 Riyadh

      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.has_weekly_items).toBe(true);
      expect(view.days[2]).toMatchObject({
        state: 'AVAILABLE',
        item: {
          item_id: 'TRL-020',
          name: 'Amber Haze Drift Trail',
          exclusive: false,
        },
      });
      expect(view.days[6].item).toMatchObject({
        item_id: 'TRL-021',
        exclusive: true,
      });
      expect(view.active_lxp_boost).toMatchObject({ multiplier: 2 });
    });

    it('ADM-44 schedule: Launch weeks, then live-ops weeks, else a warning', async () => {
      weeks.launch_start = '2026-10-26'; // next week = Launch week 1
      weeks.weeks = [
        {
          iso_week: '2026-W52',
          day3: {
            item_id: 'TRL-901',
            name: { en: 'A', ar: null },
            asset_ref: null,
          },
          day5: { car_id: 'CAR-031', minutes: 30 },
          day7: {
            item_id: 'TRL-903',
            name: { en: 'C', ar: null },
            asset_ref: null,
          },
        },
      ];
      at(riyadhNoon(3));
      const rows = await service.schedule(12);
      expect(rows).toHaveLength(12);
      expect(rows[0]).toMatchObject({
        iso_week: '2026-W43',
        current: true,
        source: 'none',
        warning: 'No items: fixed days only',
      });
      expect(rows[1]).toMatchObject({
        week_start: '2026-10-26',
        source: 'launch',
        launch_week: 1,
        day5: { car_id: null, minutes: 30 },
        day7: { item_id: 'TRL-021' },
        warning: 'No drop car: Day 5 has no reward',
      });
      expect(rows[8]).toMatchObject({ source: 'launch', launch_week: 8 });
      expect(rows[9]).toMatchObject({
        iso_week: '2026-W52',
        source: 'live_ops',
      });
      expect(rows[10]).toMatchObject({ iso_week: '2026-W53', source: 'none' });
      expect(rows[11]).toMatchObject({ iso_week: '2027-W01', source: 'none' });
    });

    it('BF34a NEW-3: Day 5 = the drop car of the week, even with no Day 3 / 7 items; a stored car is ignored', async () => {
      weeks.launch_start = '2026-10-26';
      weeks.launch_weeks[0].day5 = { car_id: 'CAR-099', minutes: 45 };
      store.drops = [
        // Thu 22 Oct 20:00 GST: the current week (no items).
        { at: '2026-10-22T16:00:00Z', cars: ['CAR-040', 'CAR-041'] },
        // Thu 29 Oct 20:00 GST: Launch week 1.
        { at: '2026-10-29T16:00:00Z', cars: ['CAR-031'] },
      ];
      at(riyadhNoon(3));
      const rows = await service.schedule(3);
      expect(rows[0]).toMatchObject({
        source: 'none',
        day5: { car_id: 'CAR-040', minutes: 30 },
        warning: 'No Day 3 / Day 7 items this week',
      });
      expect(rows[1]).toMatchObject({
        source: 'launch',
        day5: { car_id: 'CAR-031', minutes: 45 },
        warning: null,
      });
      // Launch week 2: no drop that week.
      expect(rows[2]).toMatchObject({
        source: 'launch',
        day5: { car_id: null, minutes: 30 },
        warning: 'No drop car: Day 5 has no reward',
      });

      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.has_weekly_items).toBe(false);
      expect(view.days[4]).toMatchObject({
        day: 5,
        rental: { car_id: 'CAR-040', minutes: 30 },
      });
    });
  });

  describe('BF16 EX-006 Daily Reward RC split (A/B)', () => {
    const weekStart = new Date('2026-10-18T21:00:00Z'); // Mon 00:00 Riyadh
    let assignmentAt: jest.Mock;
    let exposeOnce: jest.Mock;

    beforeEach(() => {
      assignmentAt = jest.fn(async () => ({
        variant: 'B',
        paused: false,
        params: { 'daily_calendar.daily_rc': { day1: 175, day4: 175 } },
      }));
      exposeOnce = jest.fn(async () => true);
      const hooks = new AbHooksService(
        { assignmentAt } as never,
        clock,
        { exposeOnce, exposureOf: jest.fn() } as never,
        {
          findById: () => ({
            lean: async () => ({ createdAt: new Date('2026-09-01T00:00:00Z') }),
          }),
        } as never,
      );
      Object.assign(service, { abHooks: hooks });
    });

    it('B: Day 1 pays 175 RC and logs the exposure (EV-011 day 1)', async () => {
      at(riyadhNoon(1));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.rc?.base).toBe(175);
      expect(assignmentAt.mock.calls[0][1]).toBe('EX-006');
      expect(assignmentAt.mock.calls[0][2]).toEqual(weekStart);
      expect(exposeOnce).toHaveBeenCalledWith(userId, 'EX-006', 'B');
    });

    it('B: Day 4 pays 175 RC; no exposure off Day 1', async () => {
      at(riyadhNoon(4));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.rc?.base).toBe(175);
      expect(exposeOnce).not.toHaveBeenCalled();
    });

    it('the calendar shows the arm the week uses; outside the test the live 150 / 200', async () => {
      at(riyadhNoon(2));
      let view = await service.calendar(userId, Language.ENGLISH);
      expect(view.days[0].rc).toBe(175);
      expect(view.days[3].rc).toBe(175);
      assignmentAt.mockResolvedValue(null);
      view = await service.calendar(userId, Language.ENGLISH);
      expect(view.days[0].rc).toBe(150);
      expect(view.days[3].rc).toBe(200);
      at(riyadhNoon(1));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.rc?.base).toBe(150);
      expect(exposeOnce).not.toHaveBeenCalled();
    });
  });
});
