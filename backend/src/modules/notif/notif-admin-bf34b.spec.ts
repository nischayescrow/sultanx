import { Types } from 'mongoose';
import { ClockService } from '@/modules/clock/clock.service';
import { NotifService } from './notif.service';
import {
  NotifSegmentRequestsService,
  SEGMENT_REQUEST_MOVERS,
} from './notif-segment-requests.service';
import { NotifSegmentRequestsController } from './notif-segment-requests.controller';
import { ADMIN_ROLES_KEY } from '@/common/decorators/admin-roles.constant';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AdminGuard } from '@/common/guards/admin.guard';
import { STAFF_ROLES, UserRole } from '@/modules/user/schemas/user.schema';
import {
  FixtureWarehouseReader,
  WAREHOUSE_FIXTURE,
} from '@/modules/warehouse/warehouse-readers';
import { NotifAdminService, TEST_SENDS_PER_HOUR } from './notif-admin.service';
import { SendLogRepository } from './repositories/send-log.repository';
import { OptoutEventRepository } from './repositories/optout-event.repository';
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

/**
 * Maulik §107: an opt-out counts against a campaign only within
 * `notif_guardrails.opt_out_window_h` (24 h) of that campaign's push; with
 * two or more pushes in the window it counts against the most recent only.
 */
describe('§107 opt-out window attribution', () => {
  const H = 3600;
  const A = new Types.ObjectId();
  const B = new Types.ObjectId();
  type Ev = {
    lastCampaignId: Types.ObjectId | null;
    sincePushS: number | null;
  };

  /** The repository's real pipeline, evaluated in memory ($match + $group). */
  function repoOver(events: Ev[]) {
    const model = {
      aggregate: jest.fn(async (pipeline: Record<string, any>[]) => {
        const m = pipeline[0].$match;
        const ids = (m.lastCampaignId.$in as Types.ObjectId[]).map(String);
        const n = new Map<string, number>();
        for (const e of events) {
          if (!e.lastCampaignId || !ids.includes(String(e.lastCampaignId)))
            continue;
          if (e.sincePushS === null || e.sincePushS > m.sincePushS.$lte)
            continue;
          const k = String(e.lastCampaignId);
          n.set(k, (n.get(k) ?? 0) + 1);
        }
        return [...n].map(([k, v]) => ({ _id: new Types.ObjectId(k), n: v }));
      }),
    };
    return new OptoutEventRepository(model as never);
  }

  it('23 h after the push counts; 25 h does not', async () => {
    const repo = repoOver([
      { lastCampaignId: A, sincePushS: 23 * H },
      { lastCampaignId: A, sincePushS: 25 * H },
      { lastCampaignId: A, sincePushS: 24 * H },
    ]);
    expect(await repo.perCampaign([A], 24 * H)).toEqual({ [String(A)]: 2 });
  });

  it('changing opt_out_window_h moves the window', async () => {
    const repo = repoOver([
      { lastCampaignId: A, sincePushS: 23 * H },
      { lastCampaignId: A, sincePushS: 25 * H },
    ]);
    expect(await repo.perCampaign([A], 12 * H)).toEqual({});
    expect(await repo.perCampaign([A], 48 * H)).toEqual({ [String(A)]: 2 });
  });

  it('the monitor reads the window from config each time', async () => {
    let windowH = 24;
    const perCampaign = jest.fn(async () => ({}));
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(NOW);
    const none = {} as never;
    const svc = new NotifAdminService(
      none,
      { list: async () => ({ rows: [], total: 0 }) } as never,
      none,
      { perMinute: async () => [] } as never,
      none,
      none,
      none,
      none,
      { transportLive: false } as never,
      none,
      { counts: async () => ({}) } as never,
      {
        get: async () => ({
          opt_out_window_h: windowH,
          error_spike_window_min: 15,
        }),
      } as never,
      none,
      clock,
      none,
      none,
      none,
      undefined,
      { perCampaign } as never,
    );
    expect((await svc.monitor()).opt_out_window_h).toBe(24);
    windowH = 6;
    expect((await svc.monitor()).opt_out_window_h).toBe(6);
    expect(perCampaign.mock.calls.map((c) => (c as unknown[])[1])).toEqual([
      24 * H,
      6 * H,
    ]);
  });

  it('two pushes inside the window: only the later campaign gets the opt-out, once', async () => {
    const recorded: Ev[] = [];
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(NOW);
    const earlier = {
      nt: 'NT-016',
      campaignId: A,
      at: new Date(NOW.getTime() - 5 * H * 1000),
    };
    const later = {
      nt: 'NT-020',
      campaignId: B,
      at: new Date(NOW.getTime() - 2 * H * 1000),
    };
    const svc = new NotifService(
      {} as never,
      {
        findByUser: async () => ({ pushEnabled: true }),
        patch: async (_u: string, set: Record<string, unknown>) => set,
      } as never,
      {
        lastPerCategory: async () => ({
          [NotifCategory.LIVEOPS]: earlier,
          [NotifCategory.SOCIAL]: later,
        }),
      } as never,
      {} as never,
      clock,
      {
        record: jest.fn(async (rows: Ev[]) => void recorded.push(...rows)),
      } as never,
    );
    await svc.updatePreferences('507f1f77bcf86cd799439011', {
      push_enabled: false,
    } as never);
    expect(recorded).toEqual([
      expect.objectContaining({
        scope: 'push',
        lastCampaignId: B,
        sincePushS: 2 * H,
      }),
    ]);
    const repo = repoOver(recorded);
    expect(await repo.perCampaign([A, B], 24 * H)).toEqual({
      [String(B)]: 1,
    });
  });

  it('within one category the newest push is the one kept (sort by time, then first)', async () => {
    const aggregate = jest.fn(async () => []);
    await new SendLogRepository({ aggregate } as never).lastPerCategory(
      '507f1f77bcf86cd799439011',
    );
    const pipeline = (aggregate.mock.calls[0] as unknown[])[0] as Record<
      string,
      unknown
    >[];
    expect(pipeline[1]).toEqual({ $sort: { at: -1 } });
    expect(pipeline[2]).toEqual({
      $group: { _id: '$category', row: { $first: '$$ROOT' } },
    });
  });
});

/** Maulik §108 #7 (interim until Ashish answers §68): ADM-27 request moves. */
describe('§108 #7 segment request moves', () => {
  type R = Record<string, any>;
  function setup(rows: R[], warehouseIds: string[] = []) {
    const model = {
      findById: (id: string) => ({
        lean: async () => {
          const r = rows.find((x) => String(x._id) === id);
          return r ? { ...r } : null;
        },
      }),
      find: (q: R) => ({
        lean: async () =>
          rows
            .filter((r) => r.status === q.status && r.segmentId != null)
            .map((r) => ({ ...r })),
      }),
      findOne: (q: R) => ({
        lean: async () => {
          const r = rows.find(
            (x) =>
              String(x._id) !== String(q._id.$ne) &&
              x.segmentId === q.segmentId &&
              (q.status.$in as unknown[]).includes(x.status ?? null),
          );
          return r ? { ...r } : null;
        },
      }),
      updateOne: jest.fn(async (q: R, u: R) => {
        const r = rows.find((x) => String(x._id) === String(q._id));
        const st = r?.status ?? null;
        const ok =
          r &&
          (typeof q.status === 'string'
            ? st === q.status
            : (q.status.$in as unknown[]).includes(st));
        if (!ok) return { matchedCount: 0 };
        Object.assign(r, u.$set);
        return { matchedCount: 1 };
      }),
    };
    // list() reads with sort/limit/lean after syncLive.
    const listFind = model.find;
    (model as R).find = (q: R) =>
      q && q.status
        ? listFind(q)
        : {
            sort: () => ({
              limit: () => ({ lean: async () => rows.map((r) => ({ ...r })) }),
            }),
          };
    const audit = { record: jest.fn(async () => undefined) };
    const clock = new ClockService();
    jest.spyOn(clock, 'now').mockReturnValue(NOW);
    const warehouse = {
      segmentCounts: async () => ({
        source: 'fixture',
        refreshed_at: null,
        rows: Object.fromEntries(warehouseIds.map((i) => [i, 10])),
      }),
    };
    const svc = new NotifSegmentRequestsService(
      model as never,
      clock,
      audit as never,
      undefined,
      warehouse as never,
    );
    return { svc, audit, model };
  }
  const req = (o: R = {}) => ({
    _id: new Types.ObjectId(),
    requestNo: 3,
    name: 'Garage browsers',
    logic: 'opened Garage >= 3 times in 7d',
    use: null,
    reason: 'Drop teaser',
    requesterRole: 'MARKETING',
    mailResult: null,
    createdAt: NOW,
    ...o,
  });

  it('only ADMIN moves a request (the one role constant is empty; ADMIN always passes)', () => {
    expect(SEGMENT_REQUEST_MOVERS).toEqual([]);
    expect(
      Reflect.getMetadata(
        ADMIN_ROLES_KEY,
        NotifSegmentRequestsController.prototype.move,
      ),
    ).toEqual([]);
  });

  it('Requested -> In build (with the library id) -> Live, each move audited', async () => {
    const row = req(); // filed before §108: no status field = requested
    const { svc, audit } = setup([row]);
    const a = await svc.move(
      String(row._id),
      { status: 'in_build', segment_id: 'SG-17' },
      { actorId: 'admin1' },
    );
    expect(a).toMatchObject({
      request_id: 'SRQ-0003',
      status: 'in_build',
      segment_id: 'SG-17',
      status_at: NOW.toISOString(),
    });
    const b = await svc.move(
      String(row._id),
      { status: 'live', reason: 'shipped' },
      { actorId: 'admin1' },
    );
    expect(b).toMatchObject({ status: 'live', segment_id: 'SG-17' });
    expect(audit.record.mock.calls).toEqual([
      [
        {
          target: 'notif_segment_request:SRQ-0003',
          before: { status: 'requested', segment_id: null },
          after: { status: 'in_build', segment_id: 'SG-17' },
          reason: null,
        },
        { actorId: 'admin1' },
      ],
      [
        {
          target: 'notif_segment_request:SRQ-0003',
          before: { status: 'in_build', segment_id: 'SG-17' },
          after: { status: 'live', segment_id: 'SG-17' },
          reason: 'shipped',
        },
        { actorId: 'admin1' },
      ],
    ]);
  });

  it('no skipping, no going back, no segment id outside In build; unknown id 404', async () => {
    const fresh = req();
    const live = req({ status: 'live', segmentId: 'SG-17' });
    const { svc, audit } = setup([fresh, live]);
    await expect(
      svc.move(String(fresh._id), { status: 'live' }, { actorId: 'a' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      svc.move(String(live._id), { status: 'in_build' }, { actorId: 'a' }),
    ).rejects.toBeInstanceOf(ConflictException);
    const ib = req({ status: 'in_build' });
    const two = setup([ib]);
    await expect(
      two.svc.move(
        String(ib._id),
        { status: 'live', segment_id: 'SG-18' },
        { actorId: 'a' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      svc.move('nope', { status: 'in_build' }, { actorId: 'a' }),
    ).rejects.toMatchObject({ status: 404 });
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('turns Live by itself once its segment shows in the library (warehouse import), once, with a SYSTEM audit row', async () => {
    const waiting = req({ status: 'in_build', segmentId: 'SG-17' });
    const notYet = req({
      requestNo: 4,
      status: 'in_build',
      segmentId: 'SG-18',
    });
    const { svc, audit } = setup([waiting, notYet], ['SG-17']);
    const list = await svc.list();
    expect(list.map((r) => [r.request_id, r.status])).toEqual([
      ['SRQ-0003', 'live'],
      ['SRQ-0004', 'in_build'],
    ]);
    expect(audit.record).toHaveBeenCalledTimes(1);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        target: 'notif_segment_request:SRQ-0003',
        before: { status: 'in_build', segment_id: 'SG-17' },
        after: { status: 'live', segment_id: 'SG-17' },
      }),
      { actorId: null },
    );
    await svc.list();
    expect(audit.record).toHaveBeenCalledTimes(1);
  });

  it('§109: non-ADMIN roles get 403 on any move; ADMIN passes', async () => {
    const ctx = (user: string) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ user }) }),
        getHandler: () => NotifSegmentRequestsController.prototype.move,
        getClass: () => NotifSegmentRequestsController,
      }) as never;
    const users = {
      isAdmin: jest.fn(async (u: string) => u === 'admin'),
      getStaffRole: jest.fn(async () => UserRole.MARKETING),
    };
    const guard = new AdminGuard(users as never, new Reflector());
    const others = STAFF_ROLES.filter((r) => r !== UserRole.ADMIN);
    expect(others.length).toBeGreaterThan(0);
    for (const role of others) {
      users.getStaffRole.mockResolvedValueOnce(role);
      await expect(
        guard.canActivate(ctx(`staff-${role}`)),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    await expect(guard.canActivate(ctx('admin'))).resolves.toBe(true);
  });

  it('§109: ADMIN rejects from Requested or In build with a reason, audited; no reason is refused', async () => {
    const fresh = req();
    const ib = req({ requestNo: 4, status: 'in_build', segmentId: 'SG-17' });
    const { svc, audit } = setup([fresh, ib]);
    for (const blank of [undefined, null, '', '   ']) {
      await expect(
        svc.move(
          String(fresh._id),
          { status: 'rejected', reason: blank },
          { actorId: 'admin1' },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    expect(audit.record).not.toHaveBeenCalled();
    const a = await svc.move(
      String(fresh._id),
      { status: 'rejected', reason: '  duplicate of SG-12 ' },
      { actorId: 'admin1' },
    );
    expect(a).toMatchObject({
      status: 'rejected',
      reject_reason: 'duplicate of SG-12',
      status_at: NOW.toISOString(),
    });
    const b = await svc.move(
      String(ib._id),
      { status: 'rejected', reason: 'logic not buildable' },
      { actorId: 'admin1' },
    );
    expect(b).toMatchObject({ status: 'rejected', segment_id: 'SG-17' });
    expect(audit.record.mock.calls[0]).toEqual([
      {
        target: 'notif_segment_request:SRQ-0003',
        before: { status: 'requested', segment_id: null },
        after: { status: 'rejected', segment_id: null },
        reason: 'duplicate of SG-12',
      },
      { actorId: 'admin1' },
    ]);
    expect(audit.record).toHaveBeenCalledTimes(2);
    // Rejected and Live are closed.
    for (const to of ['in_build', 'live', 'rejected'] as const) {
      await expect(
        svc.move(
          String(fresh._id),
          { status: to, reason: 'x' },
          { actorId: 'a' },
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    }
    const live = req({ requestNo: 5, status: 'live' });
    await expect(
      setup([live]).svc.move(
        String(live._id),
        { status: 'rejected', reason: 'x' },
        { actorId: 'a' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('§109: a Rejected request never turns Live, even if its segment shows in the library', async () => {
    const rejected = req({ status: 'rejected', segmentId: 'SG-17' });
    const { svc, audit } = setup([rejected], ['SG-17']);
    const list = await svc.list();
    expect(list.map((r) => r.status)).toEqual(['rejected']);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('§110: a wrong id format is refused; an id linked to another open request is refused', async () => {
    const fresh = req();
    const other = req({ requestNo: 4, status: 'in_build', segmentId: 'SG-40' });
    const closed = req({
      requestNo: 5,
      status: 'rejected',
      segmentId: 'SG-41',
    });
    const { svc, audit } = setup([fresh, other, closed]);
    for (const bad of ['SG-1', 'sg-40', 'SEG-40', 'SG-4000']) {
      await expect(
        svc.move(
          String(fresh._id),
          { status: 'in_build', segment_id: bad },
          { actorId: 'admin1' },
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    }
    await expect(
      svc.move(
        String(fresh._id),
        { status: 'in_build', segment_id: 'SG-40' },
        { actorId: 'admin1' },
      ),
    ).rejects.toMatchObject({
      response: { code: 'NOTIF_SEGMENT_REQUEST_SEGMENT_ID_TAKEN' },
    });
    expect(audit.record).not.toHaveBeenCalled();
    // A Rejected request no longer holds its id.
    await expect(
      svc.move(
        String(fresh._id),
        { status: 'in_build', segment_id: 'SG-41' },
        { actorId: 'admin1' },
      ),
    ).resolves.toMatchObject({ status: 'in_build', segment_id: 'SG-41' });
  });

  it('§110: an id already in the library goes straight to Live, with an audit row', async () => {
    const fresh = req();
    const { svc, audit } = setup([fresh], ['SG-42']);
    const out = await svc.move(
      String(fresh._id),
      { status: 'in_build', segment_id: 'SG-42' },
      { actorId: 'admin1' },
    );
    expect(out).toMatchObject({ status: 'live', segment_id: 'SG-42' });
    expect(audit.record.mock.calls.map((c) => [c[0].after, c[1]])).toEqual([
      [{ status: 'in_build', segment_id: 'SG-42' }, { actorId: 'admin1' }],
      [{ status: 'live', segment_id: 'SG-42' }, { actorId: null }],
    ]);
  });

  it('§110: ADMIN changes the id while In build (audited); the new id turns Live once when it appears', async () => {
    const ib = req({ status: 'in_build', segmentId: 'SG-43' });
    const { svc, audit } = setup([ib], ['SG-44']);
    // No id: nothing to change.
    await expect(
      svc.move(String(ib._id), { status: 'in_build' }, { actorId: 'admin1' }),
    ).rejects.toBeInstanceOf(ConflictException);
    const changed = await svc.move(
      String(ib._id),
      { status: 'in_build', segment_id: 'SG-45', reason: 'typo' },
      { actorId: 'admin1' },
    );
    expect(changed).toMatchObject({ status: 'in_build', segment_id: 'SG-45' });
    expect(audit.record).toHaveBeenCalledWith(
      {
        target: 'notif_segment_request:SRQ-0003',
        before: { status: 'in_build', segment_id: 'SG-43' },
        after: { status: 'in_build', segment_id: 'SG-45' },
        reason: 'typo',
      },
      { actorId: 'admin1' },
    );
    // Changing to an id already in the library goes Live at once.
    const live = await svc.move(
      String(ib._id),
      { status: 'in_build', segment_id: 'SG-44' },
      { actorId: 'admin1' },
    );
    expect(live).toMatchObject({ status: 'live', segment_id: 'SG-44' });
    expect(audit.record).toHaveBeenCalledTimes(3);
    // Live is closed: no more id changes.
    await expect(
      svc.move(
        String(ib._id),
        { status: 'in_build', segment_id: 'SG-46' },
        { actorId: 'admin1' },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('a library segment from the code list counts too; a race never moves it twice', async () => {
    const waiting = req({ status: 'in_build', segmentId: 'SG-01' });
    const { svc, audit, model } = setup([waiting]);
    model.updateOne.mockResolvedValueOnce({ matchedCount: 0 });
    expect(await svc.syncLive()).toBe(0);
    expect(audit.record).not.toHaveBeenCalled();
    expect(await svc.syncLive()).toBe(1);
    expect(waiting.status).toBe('live');
  });
});
