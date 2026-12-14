import { localInstant } from './notif-policy';
import {
  NotifSchedulerService,
  firstTarget,
  nextDate,
} from './notif-scheduler.service';
import { CampaignRepeat } from './schemas/notif-campaign.schema';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';

const schedule = (over: Record<string, unknown>) => ({
  schedule: {
    mode: 'recurring' as const,
    local_time: true,
    at: null,
    day: null,
    slot: '19:00',
    repeat: CampaignRepeat.DAILY,
    weekday: null,
    until: null,
    ...over,
  },
});

describe('campaign schedule helpers', () => {
  it('weekly runs land on the weekday; until ends the run', () => {
    const c = schedule({ repeat: CampaignRepeat.WEEKLY, weekday: 4 });
    expect(nextDate(c, '2026-11-02')).toBe('2026-11-05'); // Thursday
    expect(
      nextDate(schedule({ until: '2026-11-01' }), '2026-11-02'),
    ).toBeNull();
  });

  it('a local-time run starts in the earliest zone (UTC+14)', () => {
    const c = schedule({});
    expect(firstTarget(c, '2026-11-05').toISOString()).toBe(
      localInstant('2026-11-05', '19:00', 'Etc/GMT-14').toISOString(),
    );
    const server = schedule({ local_time: false });
    expect(firstTarget(server, '2026-11-05').toISOString()).toBe(
      localInstant('2026-11-05', '19:00', 'Asia/Riyadh').toISOString(),
    );
  });
});

describe('NT-031 Treasury Statement (B7)', () => {
  function setup(changes: unknown[], now: Date, seasonNo = 2) {
    const inbox = { write: jest.fn().mockResolvedValue({ created: true }) };
    const marks = {
      has: jest.fn().mockResolvedValue(false),
      claim: jest.fn().mockResolvedValue(true),
    };
    const sources = {
      activeSince: jest
        .fn()
        .mockResolvedValueOnce(['64b000000000000000000001'])
        .mockResolvedValue([]),
    };
    const values: Record<string, unknown> = {
      prosperity: { changes },
      season_calendar: { seasons: [] },
    };
    const config = {
      get: jest.fn((k: string) => Promise.resolve(values[k])),
      onChange: jest.fn(),
    };
    const clock = { now: () => now, seasonIndex: () => seasonNo };
    const service = new NotifSchedulerService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      marks as never,
      sources as never,
      {} as never,
      {} as never,
      config as never,
      clock as never,
      inbox as never,
    );
    return { service, inbox, marks };
  }

  const change = (index: number, from: string, emergency = false) => ({
    index,
    effective_from: from,
    emergency,
    statement: { en: `Index ${index}`, ar: null },
    disclosure: emergency ? { en: 'hotfix', ar: null } : null,
  });

  it('an emergency hotfix live now writes the statement to active Captains once', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox, marks } = setup(
      [
        change(1.05, '2026-10-01T00:00:00.000Z'),
        change(0.95, '2026-11-04T09:59:00.000Z', true),
      ],
      now,
    );
    await service.treasury();
    expect(inbox.write).toHaveBeenCalledTimes(1);
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.TREASURY_STATEMENT,
        sourceRef: 'prosperity:2026-11-04T09:59:00.000Z',
        vars: expect.objectContaining({ from: 1.05, to: 0.95, season_no: 2 }),
        text: { en: 'Index 0.95', ar: null },
      }),
    );
    expect(marks.claim).toHaveBeenCalledWith(
      'nt031:2026-11-04T09:59:00.000Z',
      now,
    );
  });

  it('M22 ECO-06 read fields: sources, Regular Captain day/week, hotfix disclosure', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox } = setup(
      [
        change(1.05, '2026-10-01T00:00:00.000Z'),
        change(1, '2026-11-04T09:59:00.000Z', true),
      ],
      now,
    );
    await service.treasury();
    expect(inbox.write.mock.calls[0][0].vars).toEqual({
      season_no: 2,
      from: 1.05,
      to: 1,
      emergency: true,
      disclosure: { en: 'hotfix', ar: null },
      applies_to: 'match,mission,daily_bonus,club_challenge,milestone',
      reg_day_from: 336,
      reg_day_to: 320,
      reg_week_from: 2_352,
      reg_week_to: 2_240,
    });
  });

  it('BF61 A2-I3: a hotfix uses the "hotfix" title (no season), also before Season 1', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox } = setup(
      [change(0.95, '2026-11-04T09:59:00.000Z', true)],
      now,
      0,
    );
    await service.treasury();
    expect(inbox.write.mock.calls[0][0]).toMatchObject({
      template: 'hotfix',
      vars: { season_no: 0, emergency: true },
    });
  });

  it('BF61 A2-I3: a season-boundary statement keeps the default (season) title', async () => {
    const now = new Date('2027-02-01T10:00:00Z');
    const { service, inbox } = setup(
      [change(1.05, '2027-01-31T21:00:00.000Z')],
      now,
    );
    await service.treasury();
    expect(inbox.write.mock.calls[0][0].template).toBeUndefined();
  });

  it('no statement for a future change, old history or an unchanged index', async () => {
    const now = new Date('2026-11-04T10:00:00Z');
    const { service, inbox } = setup(
      [
        change(1.05, '2026-09-01T00:00:00.000Z'),
        change(1.05, '2026-11-03T00:00:00.000Z'),
        change(1.1, '2026-12-01T00:00:00.000Z'),
      ],
      now,
    );
    await service.treasury();
    expect(inbox.write).not.toHaveBeenCalled();
  });
});

describe('M22 NT-012 wishlist check (Maulik s49: 19:30 local, restock at once)', () => {
  const A = '64b0000000000000000000a1'; // Asia/Riyadh (UTC+3)
  const B = '64b0000000000000000000b2'; // Europe/London (UTC+0 in November)
  function setup(redrop: string | null = null) {
    const claimed = new Set<string>();
    const marks = {
      claim: jest.fn((k: string) => {
        if (claimed.has(k)) return Promise.resolve(false);
        claimed.add(k);
        return Promise.resolve(true);
      }),
    };
    const profiles = {
      zonesOf: jest.fn().mockResolvedValue(['Asia/Riyadh', 'Europe/London']),
      findByUsers: jest.fn().mockResolvedValue([
        { userId: A, tzName: 'Asia/Riyadh' },
        { userId: B, tzName: 'Europe/London' },
      ]),
    };
    let now = new Date(0);
    const clock = { now: () => now };
    const service = new NotifSchedulerService(
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      marks as never,
      {} as never,
      profiles as never,
      {} as never,
      {} as never,
      clock as never,
      {} as never,
    );
    const w = {
      page: jest.fn((after: string | null) =>
        Promise.resolve(after ? [] : [A, B]),
      ),
      check: jest.fn().mockResolvedValue(1),
      restockId: jest.fn().mockResolvedValue(redrop),
    };
    service.setWishlistCheck(w);
    return { service, w, at: (iso: string) => (now = new Date(iso)) };
  }

  it("each Captain's own 19:30: Riyadh first, London three hours later, once a day", async () => {
    const { service, w, at } = setup();
    at('2026-11-24T16:20:00Z'); // 19:20 Riyadh
    await service.wishlist();
    expect(w.check).not.toHaveBeenCalled();
    at('2026-11-24T16:35:00Z'); // 19:35 Riyadh, 16:35 London
    await service.wishlist();
    expect(w.check.mock.calls).toEqual([[[A], 'daily']]);
    at('2026-11-24T16:50:00Z');
    await service.wishlist();
    expect(w.check).toHaveBeenCalledTimes(1);
    at('2026-11-24T19:35:00Z'); // 19:35 London
    await service.wishlist();
    expect(w.check.mock.calls[1]).toEqual([[B], 'daily']);
    at('2026-11-25T16:35:00Z'); // next local day, Riyadh again
    await service.wishlist();
    expect(w.check.mock.calls[2]).toEqual([[A], 'daily']);
  });

  it('after the window (quiet hours from 23:00) a missed day is skipped', async () => {
    const { service, w, at } = setup();
    at('2026-11-24T20:10:00Z'); // 23:10 Riyadh, 20:10 London
    await service.wishlist();
    expect(w.check.mock.calls).toEqual([[[B], 'daily']]);
  });

  it('a Re-Drop: restock check at once for every wisher, once per Re-Drop', async () => {
    const { service, w, at } = setup('RD-02');
    at('2026-11-24T02:00:00Z'); // 05:00 Riyadh: the send policy defers it past quiet hours
    await service.wishlist();
    expect(w.check.mock.calls).toEqual([[[A, B], 'restock']]);
    await service.wishlist();
    expect(w.check).toHaveBeenCalledTimes(1);
  });

  it('no check registered → nothing', async () => {
    const { service, w, at } = setup('RD-02');
    service.setWishlistCheck(null);
    at('2026-11-24T16:35:00Z');
    await service.wishlist();
    expect(w.restockId).not.toHaveBeenCalled();
  });
});

describe('Ashish 2026-12-01 row 13: error-spike auto-pause', () => {
  const NOW = new Date('2027-01-10T12:00:00Z');
  const setup = (sent: number, failed: number, channel = 'push') => {
    const update = jest.fn(async () => ({}));
    const countsFor = jest.fn(async () => ({
      outcomes: { sent, failed },
      reasons: {},
      delivered: 0,
      variants: {},
      variantReasons: {},
    }));
    const config = {
      get: jest.fn(async () => ({
        error_spike_fail_pct: 5,
        error_spike_window_min: 15,
        error_spike_min_sends: 500,
      })),
    };
    const service = new NotifSchedulerService(
      {} as never,
      {} as never,
      {} as never,
      { update } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      config as never,
      { now: () => NOW } as never,
      {} as never,
      undefined,
      undefined,
      { countsFor } as never,
    );
    const c = { _id: 'c1', nt: 'NT-021', channel } as never;
    return { service, update, countsFor, c };
  };

  it('pauses a push campaign over 5 % failed in the last 15 min (Resume stays manual)', async () => {
    const { service, update, countsFor, c } = setup(560, 40);
    await expect(service.errorSpike(c)).resolves.toBe(true);
    expect(countsFor).toHaveBeenCalledWith(
      expect.objectContaining({
        at: { $gte: new Date(NOW.getTime() - 15 * 60_000) },
      }),
    );
    expect(update).toHaveBeenCalledWith('c1', ['running'], {
      status: 'paused',
      pauseReason:
        'Auto-paused · error spike: 40 of 600 sends failed in 15 min (over 5%)',
      updatedAt: NOW,
    });
  });

  it('does not count until 500 sends went out in the window, and 5 % exactly is not over', async () => {
    for (const [sent, failed] of [
      [400, 99],
      [570, 30],
    ]) {
      const { service, update, c } = setup(sent, failed);
      await expect(service.errorSpike(c)).resolves.toBe(false);
      expect(update).not.toHaveBeenCalled();
    }
  });

  it('row 18: the 500 are counted in the same rolling 15-min window as the failures (499 never triggers, 500 can)', async () => {
    // 499 sends in the window, 6 % failed: below 500, the 5 % rule does not apply.
    const low = setup(469, 30);
    await expect(low.service.errorSpike(low.c)).resolves.toBe(false);
    // 500 sends in the window, 5.2 % failed: paused.
    const at = setup(474, 26);
    await expect(at.service.errorSpike(at.c)).resolves.toBe(true);
    // One query, one window, for both the 500 and the failure %.
    expect(at.countsFor).toHaveBeenCalledTimes(1);
    expect(at.countsFor).toHaveBeenCalledWith(
      expect.objectContaining({
        at: { $gte: new Date(NOW.getTime() - 15 * 60_000) },
      }),
    );
  });

  it('Inbox campaigns are never checked', async () => {
    const { service, countsFor, c } = setup(0, 600, 'inbox');
    await expect(service.errorSpike(c)).resolves.toBe(false);
    expect(countsFor).not.toHaveBeenCalled();
  });
});
