import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { NotifService } from './notif.service';
import { NotifSegmentRequestsService } from './notif-segment-requests.service';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  FixtureWarehouseReader,
  WAREHOUSE_FIXTURE,
} from '@/modules/warehouse/warehouse-readers';
import { NotifAdminService, TEST_SENDS_PER_HOUR } from './notif-admin.service';
import { SendLogRepository } from './repositories/send-log.repository';
import {
  NOTIF_CATEGORIES,
  NotifCategory,
  SendOutcome,
  SuppressReason,
} from './types/notif.types';

const NOW = new Date('2027-02-10T14:25:00Z');
const DAY = 86_400_000;

/** NotifAdminService with only the collaborators a test needs. */
function service(parts: {
  sendLog?: unknown;
  events?: unknown;
  profiles?: unknown;
  config?: unknown;
  redis?: unknown;
}) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(NOW);
  const none = {} as never;
  return new NotifAdminService(
    none,
    none,
    none,
    (parts.sendLog ?? none) as never,
    (parts.events ?? none) as never,
    (parts.profiles ?? none) as never,
    none,
    none,
    none,
    none,
    none,
    (parts.config ?? none) as never,
    none,
    clock,
    (parts.redis ?? none) as never,
    none,
    none,
  );
}

describe('BF34b #14 notif admin', () => {
  it('N-08: remaining test sends this hour read the same counter as the limit', async () => {
    const get = jest.fn(async () => '7');
    const quota = await service({ redis: { get } }).testQuota('staff1');
    expect(get).toHaveBeenCalledWith('notif:test-send:staff1:2027-02-10T14');
    expect(quota).toEqual({
      limit: TEST_SENDS_PER_HOUR,
      used: 7,
      remaining: 13,
      resets_at: '2027-02-10T15:00:00.000Z',
    });
  });

  it('N-08: no sends yet → 20 left; over the limit never goes negative', async () => {
    expect(
      await service({ redis: { get: async () => null } }).testQuota('s'),
    ).toMatchObject({ used: 0, remaining: 20 });
    expect(
      await service({ redis: { get: async () => '23' } }).testQuota('s'),
    ).toMatchObject({ used: 20, remaining: 0 });
  });

  it('N-16: the scorecard shows opt-outs per variant', async () => {
    const sendLog = {
      countsFor: async () => ({
        outcomes: {},
        reasons: { [SuppressReason.OPT_OUT]: 5, [SuppressReason.HOLDOUT]: 2 },
        delivered: 0,
        variants: {
          A: { [SendOutcome.SENT]: 10 },
          B: { [SendOutcome.SENT]: 8 },
        },
        variantReasons: {
          A: { [SuppressReason.OPT_OUT]: 3 },
          B: { [SuppressReason.OPT_OUT]: 2 },
        },
      }),
    };
    const events = { countsForCampaign: async () => ({}) };
    const svc = service({ sendLog, events });
    jest
      .spyOn(svc as never as { campaignOr404: () => unknown }, 'campaignOr404')
      .mockResolvedValue({ _id: 'c1' });
    jest
      .spyOn(svc as never as { campaignView: () => unknown }, 'campaignView')
      .mockReturnValue({ id: 'c1' });
    const card = await svc.scorecard('c1');
    expect(card.variants.map((v) => [v.variant, v.sent, v.opt_out])).toEqual([
      ['A', 10, 3],
      ['B', 8, 2],
    ]);
    expect(card.opt_out).toBe(5);
    expect(card.uplift).toBeNull();
  });

  it('N-18: category health adds a 4-week opt-out series per category', async () => {
    const off = Object.fromEntries(NOTIF_CATEGORIES.map((c) => [c, 0]));
    const weekly = jest.fn(async () => ({
      [NOTIF_CATEGORIES[0]]: [1, 0, 2, 4],
    }));
    const svc = service({
      profiles: {
        categoryHealth: async () => ({
          total: 10,
          pushOn: 8,
          granted: 9,
          fatigued: 0,
          off,
        }),
      },
      config: {
        get: async () => ({ quiet_hours: { start: '23:00', end: '08:00' } }),
      },
      sendLog: {
        suppressedByCategory: async () => ({}),
        suppressedByCategoryWeekly: weekly,
        countQuietViolations: async () => 0,
      },
    });
    const view = await svc.categoryHealth();
    expect(weekly).toHaveBeenCalledWith(
      SuppressReason.OPT_OUT,
      new Date(NOW.getTime() - 28 * DAY),
      4,
    );
    expect(view.trend_weeks_from).toBe(
      new Date(NOW.getTime() - 28 * DAY).toISOString(),
    );
    expect(view.categories[0].suppressed_optout_weekly).toEqual([1, 0, 2, 4]);
    expect(view.categories[1].suppressed_optout_weekly).toEqual([0, 0, 0, 0]);
  });
});

describe('BF34b #14 SendLogRepository', () => {
  it('countsFor splits suppress reasons per variant', async () => {
    const model = {
      aggregate: async () => [
        { _id: { o: SendOutcome.SENT, r: null, v: 'A' }, n: 4, d: 3 },
        {
          _id: { o: SendOutcome.SUPPRESSED, r: SuppressReason.OPT_OUT, v: 'A' },
          n: 2,
          d: 0,
        },
        {
          _id: {
            o: SendOutcome.SUPPRESSED,
            r: SuppressReason.OPT_OUT,
            v: null,
          },
          n: 1,
          d: 0,
        },
      ],
    };
    const counts = await new SendLogRepository(model as never).countsFor({});
    expect(counts.variantReasons).toEqual({
      A: { [SuppressReason.OPT_OUT]: 3 },
    });
    expect(counts.reasons[SuppressReason.OPT_OUT]).toBe(3);
  });

  it('suppressedByCategoryWeekly fills 4 buckets per category, drops out-of-range weeks', async () => {
    const model = {
      aggregate: async () => [
        { _id: { c: 'social', w: 0 }, n: 2 },
        { _id: { c: 'social', w: 3 }, n: 5 },
        { _id: { c: 'social', w: 4 }, n: 9 },
        { _id: { c: 'rewards', w: 1 }, n: 1 },
      ],
    };
    const out = await new SendLogRepository(
      model as never,
    ).suppressedByCategoryWeekly(SuppressReason.OPT_OUT, NOW, 4);
    expect(out).toEqual({ social: [2, 0, 0, 5], rewards: [0, 1, 0, 0] });
  });
});

describe('BF34b NEW-16 opt-out ticker', () => {
  const USER = '64b0000000000000000000aa';
  const CAMPAIGN = new Types.ObjectId();

  function notifService(current: Record<string, unknown> | null) {
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(NOW);
    const recorded: unknown[] = [];
    const optouts = {
      record: jest.fn(async (rows: unknown[]) => void recorded.push(...rows)),
    };
    const push = {
      nt: 'NT-016',
      campaignId: CAMPAIGN,
      at: new Date(NOW.getTime() - 3_600_000),
      title: 't',
      body: 'b',
    };
    const svc = new NotifService(
      {} as never,
      {
        findByUser: async () => current,
        patch: async (_u: string, set: Record<string, unknown>) => ({
          ...current,
          ...set,
        }),
      } as never,
      {
        lastPerCategory: async () => ({ [NotifCategory.LIVEOPS]: push }),
      } as never,
      {} as never,
      clock,
      optouts as never,
    );
    return { svc, recorded, optouts };
  }

  it('a category turned off is one ticker row with the last push in it; no player id kept', async () => {
    const { svc, recorded } = notifService(null);
    await svc.updatePreferences(USER, {
      categories: {
        [NotifCategory.LIVEOPS]: false,
        [NotifCategory.SOCIAL]: true,
      },
    } as never);
    expect(recorded).toEqual([
      {
        scope: 'liveops',
        at: NOW,
        lastCampaignId: CAMPAIGN,
        lastNt: 'NT-016',
        sincePushS: 3600,
      },
    ]);
  });

  it('push turned off counts once (scope push, newest push); a no-op change writes nothing', async () => {
    const off = notifService({ pushEnabled: true });
    await off.svc.updatePreferences(USER, { push_enabled: false } as never);
    expect(off.recorded).toEqual([
      expect.objectContaining({ scope: 'push', lastNt: 'NT-016' }),
    ]);
    const again = notifService({ pushEnabled: false });
    await again.svc.updatePreferences(USER, { push_enabled: false } as never);
    expect(again.optouts.record).not.toHaveBeenCalled();
  });

  it('the ticker lists the latest rows and counts per scope', async () => {
    const optouts = {
      recent: async () => [
        {
          scope: 'social',
          at: NOW,
          lastCampaignId: CAMPAIGN,
          lastNt: 'NT-020',
          sincePushS: 60,
        },
      ],
      countsSince: jest.fn(async (since: Date) =>
        since.getTime() === NOW.getTime() - 3_600_000
          ? { social: 1 }
          : { social: 3, push: 1 },
      ),
    };
    const svc = service({});
    (svc as unknown as { optouts: unknown }).optouts = optouts;
    await expect(svc.optoutTicker()).resolves.toEqual({
      events: [
        {
          scope: 'social',
          at: NOW.toISOString(),
          campaign_id: String(CAMPAIGN),
          nt: 'NT-020',
          since_push_s: 60,
        },
      ],
      last_60m: { social: 1 },
      last_24h: { social: 3, push: 1 },
    });
  });
});

describe('BF34b NEW-15 segments', () => {
  it('refresh status: server segments are live; BigQuery ones take the warehouse count or say not connected', async () => {
    const svc = service({});
    jest
      .spyOn(svc as never as { audienceSize: () => unknown }, 'audienceSize')
      .mockResolvedValue(12);
    const none = await svc.segments();
    const sg01 = none.find((s) => s.id === 'SG-01');
    const sg04 = none.find((s) => s.id === 'SG-04');
    expect(sg01?.refresh_status).toEqual({
      state: 'live',
      source: 'server',
      refreshed_at: NOW.toISOString(),
    });
    expect(sg01?.players).toBe(12);
    expect(sg04).toMatchObject({
      players: null,
      refresh_status: {
        state: 'not_connected',
        source: 'none',
        refreshed_at: null,
      },
    });

    (svc as unknown as { warehouse: unknown }).warehouse =
      new FixtureWarehouseReader();
    const fixture = await svc.segments();
    expect(fixture.find((s) => s.id === 'SG-04')).toMatchObject({
      available: false,
      players: WAREHOUSE_FIXTURE.segments['SG-04'],
      refresh_status: {
        state: 'warehouse',
        source: 'fixture',
        refreshed_at: WAREHOUSE_FIXTURE.refreshed_at,
      },
    });
  });

  it('Request new segment: SRQ code, audit row, email to analytics, stored mail result', async () => {
    const created: Record<string, unknown>[] = [];
    const model = {
      findOne: () => ({
        sort: () => ({ lean: async () => ({ requestNo: 6 }) }),
      }),
      create: jest.fn(async (doc: Record<string, unknown>) => {
        const row = { ...doc, _id: new Types.ObjectId(), createdAt: NOW };
        created.push(row);
        return { toObject: () => row };
      }),
      updateOne: jest.fn(async () => ({})),
    };
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(NOW);
    const audit = { record: jest.fn(async () => undefined) };
    const mailer = { send: jest.fn(async () => ({ result: 'no_recipient' })) };
    const svc = new NotifSegmentRequestsService(
      model as never,
      clock,
      audit as never,
      mailer as never,
    );
    const view = await svc.create(
      {
        name: 'Garage browsers',
        logic: 'opened Garage >= 3 times in 7d',
        reason: 'Drop teaser',
      },
      { actorId: null, role: UserRole.MARKETING },
    );
    expect(view).toMatchObject({
      request_id: 'SRQ-0007',
      use: null,
      requester_role: 'MARKETING',
      mail_result: 'no_recipient',
    });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: 'notif_segment_request:SRQ-0007',
        reason: 'Drop teaser',
      }),
      { actorId: null },
    );
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        template: 'segment_request',
        role: 'analytics',
      }),
    );
    expect(model.updateOne).toHaveBeenCalledWith(
      { _id: created[0]._id },
      { $set: { mailResult: 'no_recipient' } },
    );
  });
});
