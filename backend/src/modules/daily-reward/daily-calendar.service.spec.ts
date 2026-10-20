import { BadRequestException } from '@nestjs/common';
import { Types } from 'mongoose';
import { ClockService } from '../clock/clock.service';
import type { RemoteConfigService } from '../config/config.service';
import {
  DAILY_REWARD_DEFAULTS,
  type DailyRewardConfig,
} from '../config/keys/daily-reward.schema';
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
import {
  DAILY_REWARD_LOCKED,
  DailyCalendarService,
  dailyBonusKey,
} from './daily-calendar.service';

/** Riyadh noon on a date of the week Mon 2026-10-19 … Sun 2026-10-25. */
const riyadhNoon = (day: number) =>
  new Date(Date.UTC(2026, 9, 18 + day, 9, 0, 0));

describe('DailyCalendarService (P5.7, T27)', () => {
  const userId = new Types.ObjectId().toString();
  let config: DailyRewardConfig;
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
        get: jest.fn(() => Promise.resolve(config)),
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
  });

  const at = (d: Date) => jest.spyOn(clock, 'now').mockReturnValue(d);

  describe('acceptance', () => {
    it('a Monday claim writes one 50 RC row; a repeat returns that same row', async () => {
      at(riyadhNoon(1));
      const first = await service.claim(userId, Language.ENGLISH);

      expect(first.day).toBe(1);
      expect(first.rc).toEqual({
        base: 50,
        granted: 60,
        prosperity_index: 1.2,
        transaction_id: 'txn-1',
      });
      expect(first.idempotent_replay).toBe(false);
      expect(wallet.grant).toHaveBeenCalledTimes(1);
      expect(wallet.grant).toHaveBeenCalledWith(
        expect.objectContaining({
          userId,
          asset: LedgerAsset.RC,
          amount: 50,
          source: WalletSource.DAILY_BONUS,
          idempotencyKey: dailyBonusKey(userId, '2026-10-19'),
        }),
      );

      at(new Date(riyadhNoon(1).getTime() + 3_600_000));
      const again = await service.claim(userId, Language.ENGLISH);
      expect(again.claim_id).toBe(first.claim_id);
      expect(again.rc?.transaction_id).toBe('txn-1');
      expect(again.idempotent_replay).toBe(true);
      expect(ledger.size).toBe(1);
      expect(claims.rows).toHaveLength(1);
    });

    it('the Tuesday boost (1.5×) ends 2 h after its claim; no RC', async () => {
      const claimAt = new Date('2026-10-20T10:17:42.000Z');
      at(claimAt);
      const res = await service.claim(userId, Language.ENGLISH);

      expect(res.day).toBe(2);
      expect(res.rc).toBeNull();
      expect(wallet.grant).not.toHaveBeenCalled();
      expect(res.lxp_boost).toEqual({
        multiplier: 1.5,
        starts_at: claimAt.toISOString(),
        ends_at: new Date(claimAt.getTime() + 2 * 3_600_000).toISOString(),
      });
      expect(boosts.rows).toHaveLength(1);
    });
  });

  it('Saturday: 200 RC × Prosperity and 2× LXP for 4 h', async () => {
    at(riyadhNoon(6));
    const res = await service.claim(userId, Language.ENGLISH);
    expect(res.rc).toMatchObject({ base: 200, granted: 240 });
    expect(res.lxp_boost?.multiplier).toBe(2);
    expect(
      Date.parse(res.lxp_boost!.ends_at) - Date.parse(res.lxp_boost!.starts_at),
    ).toBe(4 * 3_600_000);
  });

  it('only today counts: a claim on Thursday is Thursday, never a missed Wednesday', async () => {
    at(riyadhNoon(4));
    const res = await service.claim(userId, Language.ENGLISH);
    expect(res.day).toBe(4);
    expect(res.rc?.base).toBe(100);
  });

  describe('rotating days', () => {
    it('without a rotation anchor Wednesday is 400 DAILY_REWARD_LOCKED', async () => {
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

    it('an unmapped item is recorded for the catalog backfill', async () => {
      config.rotation_anchor = '2026-10-19';
      at(riyadhNoon(3));
      const res = await service.claim(userId, Language.ENGLISH);
      expect(res.rotation_week).toBe(1);
      expect(res.item).toMatchObject({
        item_id: 'TRL-020',
        exclusive: false,
        status: 'pending_catalog',
      });
      expect(gameDataTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    });

    it('a mapped item is granted once, keyed by the claim id', async () => {
      config.rotation_anchor = '2026-10-19';
      config.rotation[0].day7.asset_ref = {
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

      await service.claim(userId, Language.ENGLISH);
      expect(gameDataTrxn.grantInventoryCredits).toHaveBeenCalledTimes(1);
    });

    it('after the last rotation week Days 3/5/7 stay locked (no wrap)', async () => {
      config.rotation_anchor = '2026-08-24'; // week of 2026-10-19 = week 9
      at(riyadhNoon(5));
      await expect(
        service.claim(userId, Language.ENGLISH),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  it('parallel claims write one row, one ledger entry, one EV-011', async () => {
    at(riyadhNoon(1));
    const results = await Promise.all(
      Array.from({ length: 5 }, () => service.claim(userId, Language.ENGLISH)),
    );
    expect(new Set(results.map((r) => r.claim_id)).size).toBe(1);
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
      params: { day_index: 1, reward_type: 'rc', rc: 60 },
    });
  });

  it('first_claim is true only on the first-ever claim (FTU-06)', async () => {
    at(riyadhNoon(1));
    expect((await service.claim(userId, Language.ENGLISH)).first_claim).toBe(
      true,
    );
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
    it('Wednesday: Mon CLAIMED, Tue MISSED, Wed LOCKED (no rotation), Thu TOMORROW', async () => {
      at(riyadhNoon(1));
      await service.claim(userId, Language.ENGLISH);
      at(riyadhNoon(3));

      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.today).toBe(3);
      expect(view.rotation_week).toBeNull();
      expect(view.preview).toBe(false);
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
        rc: 200,
        lxp_boost: { multiplier: 2, duration_s: 14_400 },
      });
    });

    it('today is AVAILABLE with its item; the active boost is reported', async () => {
      config.rotation_anchor = '2026-10-19';
      at(new Date('2026-10-20T20:00:00Z')); // Tue 23:00 Riyadh: boost to Wed 01:00
      await service.claim(userId, Language.ENGLISH);
      at(new Date('2026-10-20T21:30:00Z')); // Wed 00:30 Riyadh

      const view = await service.calendar(userId, Language.ENGLISH);
      expect(view.rotation_week).toBe(1);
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
      expect(view.active_lxp_boost).toMatchObject({ multiplier: 1.5 });
    });

    it('the week selector maps rotation weeks to calendar weeks', async () => {
      config.rotation_anchor = '2026-10-12'; // this week = rotation week 2
      at(riyadhNoon(3));

      const past = await service.calendar(userId, Language.ENGLISH, 1);
      expect(past.days[0].day_key).toBe('2026-10-12');
      expect(past.days.every((d) => d.state === 'MISSED')).toBe(true);

      const future = await service.calendar(userId, Language.ENGLISH, 4);
      expect(future.days[2].item?.item_id).toBe('DEC-022');
      expect(future.days.every((d) => d.state === 'LOCKED')).toBe(true);
    });

    it('without an anchor a selected week is a LOCKED content preview', async () => {
      at(riyadhNoon(3));
      const view = await service.calendar(userId, Language.ENGLISH, 2);
      expect(view.preview).toBe(true);
      expect(view.days[2].item?.item_id).toBe('UGL-013');
      expect(
        view.days.every((d) => d.state === 'LOCKED' && d.day_key === null),
      ).toBe(true);
    });

    it('rejects a week beyond the rotation data', async () => {
      at(riyadhNoon(3));
      await expect(
        service.calendar(userId, Language.ENGLISH, 9),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
