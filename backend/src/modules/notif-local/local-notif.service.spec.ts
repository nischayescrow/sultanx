import { Types } from 'mongoose';
import { DAILY_REWARD_DEFAULTS } from '@/modules/config/keys/daily-reward.schema';
import { NOTIF_GUARDRAILS_DEFAULTS } from '@/modules/config/keys/notif-guardrails.schema';
import { MissionProgressStatus } from '@/modules/mission/types/mission.type';
import { addDays, localInstant } from '@/modules/notif/notif-policy';
import {
  allCategoriesOn,
  SendOutcome,
  SuppressReason,
} from '@/modules/notif/types/notif.types';
import type { PlanDay } from './local-notif.plan';
import { LocalNotifService } from './local-notif.service';

const TZ = 'Asia/Riyadh';
const MON = '2026-11-23';
const THU = addDays(MON, 3);
const TUE = addDays(MON, 1);
const at = (date: string, hhmm: string) => localInstant(date, hhmm, TZ);
const USER = new Types.ObjectId().toHexString();

function day(i: number, over: Partial<PlanDay> = {}): PlanDay {
  const dayKey = addDays(MON, i);
  return {
    dayKey,
    day: i + 1,
    startsAt: at(dayKey, '00:00'),
    endsAt: at(addDays(dayKey, 1), '00:00'),
    rc: i === 0 ? 150 : i === 3 ? 200 : 0,
    rewardName: i === 0 ? '150 RC' : 'Gold Rim',
    claimed: false,
    claimedBeforeInWeek: 0,
    ...over,
  };
}

function setup(
  opts: {
    now?: Date;
    arms?: Record<string, string | null>;
    holdout?: boolean;
    days?: PlanDay[];
    starts?: Date[];
    missionsDone?: boolean;
  } = {},
) {
  const now = opts.now ?? at(MON, '10:00');
  const claimed = new Set<string>();
  const rows: Record<string, unknown>[] = [];
  const sendLog = {
    recentByUsers: jest.fn(async () => new Map()),
    claim: jest.fn(async (doc: Record<string, unknown>) => {
      if (claimed.has(doc.claimKey as string)) return null;
      claimed.add(doc.claimKey as string);
      rows.push(doc);
      return new Types.ObjectId();
    }),
  };
  const exposed = new Set<string>();
  const exposures = {
    exposeOnce: jest.fn(async (u: string, exp: string, v: string) => {
      exposed.add(`${exp}:${v}`);
      return true;
    }),
  };
  const arms = opts.arms ?? {};
  const ab = {
    experimentFor: jest.fn(async (_u: string, exp: string) =>
      arms[exp] ? { exp_id: exp, variant: arms[exp] } : null,
    ),
    holdoutFor: jest.fn(async () => opts.holdout ?? false),
  };
  const configs: Record<string, unknown> = {
    notif: { global_enabled: true, categories: allCategoriesOn() },
    notif_guardrails: NOTIF_GUARDRAILS_DEFAULTS,
    calendar_windows: { ramadan: null },
    daily_reward: DAILY_REWARD_DEFAULTS,
  };
  const daily = {
    upcomingDays: jest.fn(async () => opts.days ?? [day(0), day(1)]),
  };
  const missions = {
    getBoard: jest.fn(async () => ({
      daily: [
        {
          status: opts.missionsDone
            ? MissionProgressStatus.CLAIMED
            : MissionProgressStatus.ACTIVE,
        },
      ],
    })),
  };
  const service = new LocalNotifService(
    { findByUser: jest.fn(async () => ({ tzName: TZ })) } as never,
    sendLog as never,
    {
      activity: jest.fn(async () => ({
        starts:
          opts.starts ??
          [1, 2, 3, 4, 5].map((i) => at(addDays(MON, -i), '17:00')),
        lastSeenAt: at(MON, '09:30'),
      })),
    } as never,
    { get: jest.fn(async (k: string) => configs[k]) } as never,
    { now: () => now } as never,
    ab as never,
    exposures as never,
    daily as never,
    missions as never,
  );
  return { service, sendLog, rows, exposures, exposed, ab, missions };
}

const fired = (dayKey: string, hhmm = '20:00', nt = 'NT-001') => ({
  nt,
  day_key: dayKey,
  fired_at: at(dayKey, hhmm).toISOString(),
  title: 'Your Daily Reward is waiting',
  body: 'body',
});

describe('BF17 LocalNotifService.plan', () => {
  it('returns NT-001 and NT-002 in the Captain’s zone with ids and app deeplinks', async () => {
    const { service } = setup();
    const view = await service.plan(USER);
    expect(view.zone).toBe(TZ);
    const today = view.entries.filter((e) => e.day_key === MON);
    expect(today.map((e) => [e.id, e.fire_at])).toEqual([
      [`NT-002:${MON}`, at(MON, '17:00').toISOString()],
      [`NT-001:${MON}`, at(MON, '20:00').toISOString()],
    ]);
    expect(today[1].deeplink).toMatch(/home\/daily_bonus$/);
    expect(today[1].show).toBe(true);
    expect(today[1].rc_day).toBe(true);
  });

  it('EX-031 B: NT-001 at the typical hour', async () => {
    const { service } = setup({ arms: { 'EX-031': 'B' } });
    const view = await service.plan(USER);
    const nt001 = view.entries.find((e) => e.id === `NT-001:${MON}`)!;
    expect(nt001.fire_at).toBe(at(MON, '17:00').toISOString());
  });

  it('daily missions all done → today’s NT-002 dropped, tomorrow kept', async () => {
    const { service, missions } = setup({ missionsDone: true });
    const ids = (await service.plan(USER)).entries.map((e) => e.id);
    expect(missions.getBoard).toHaveBeenCalledTimes(1);
    expect(ids).not.toContain(`NT-002:${MON}`);
    expect(ids).toContain(`NT-002:${TUE}`);
  });

  it('global holdout during the test: entry kept, no copy shown', async () => {
    const { service } = setup({ holdout: true });
    const view = await service.plan(USER);
    const nt001 = view.entries.find((e) => e.id === `NT-001:${MON}`)!;
    expect(nt001.show).toBe(false);
    expect([nt001.title, nt001.body]).toEqual(['', '']);
  });
});

describe('BF17 LocalNotifService.report (send log + EX-031 / EX-032 exposure)', () => {
  it('scheduled NT-001 exposes EX-031 with the arm, once per report', async () => {
    const { service, exposures } = setup({ arms: { 'EX-031': 'B' } });
    const res = await service.report(USER, {
      scheduled: [
        { nt: 'NT-001', day_key: MON },
        { nt: 'NT-001', day_key: TUE },
        { nt: 'NT-002', day_key: MON },
      ],
    });
    expect(res.scheduled).toBe(1);
    expect(exposures.exposeOnce).toHaveBeenCalledTimes(1);
    expect(exposures.exposeOnce).toHaveBeenCalledWith(USER, 'EX-031', 'B');
  });

  it('not in the test → no exposure, nothing logged for a plain schedule', async () => {
    const { service, exposures, sendLog } = setup();
    await service.report(USER, { scheduled: [{ nt: 'NT-001', day_key: MON }] });
    expect(exposures.exposeOnce).not.toHaveBeenCalled();
    expect(sendLog.claim).not.toHaveBeenCalled();
  });

  it('fired NT-001 on an RC day logs a sent row and exposes EX-032; a repeat logs nothing new', async () => {
    const { service, rows, exposures } = setup({
      now: at(THU, '21:00'),
      arms: { 'EX-032': 'B' },
    });
    const first = await service.report(USER, { fired: [fired(THU)] });
    const again = await service.report(USER, { fired: [fired(THU)] });
    expect([first.fired, again.fired]).toEqual([1, 0]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      nt: 'NT-001',
      variant: 'B',
      triggerRef: THU,
      claimKey: `${USER}:NT-001:${THU}`,
      outcome: SendOutcome.SENT,
      delivered: 1,
    });
    expect(exposures.exposeOnce).toHaveBeenCalledWith(USER, 'EX-032', 'B');
  });

  it('fired NT-001 on a non-RC day: Fallback variant, no EX-032 exposure', async () => {
    const { service, rows, exposures } = setup({
      now: at(TUE, '21:00'),
      arms: { 'EX-032': 'B' },
    });
    await service.report(USER, { fired: [fired(TUE)] });
    expect(rows[0]).toMatchObject({ variant: 'C', outcome: SendOutcome.SENT });
    expect(exposures.exposeOnce).not.toHaveBeenCalled();
  });

  it('holdout: logged as a holdout suppression with nothing sent, still exposed', async () => {
    const { service, rows, exposed } = setup({
      now: at(MON, '21:00'),
      holdout: true,
    });
    await service.report(USER, {
      scheduled: [{ nt: 'NT-001', day_key: MON }],
      fired: [fired(MON)],
    });
    expect(rows[0]).toMatchObject({
      variant: 'holdout',
      outcome: SendOutcome.SUPPRESSED,
      suppressReason: SuppressReason.HOLDOUT,
      title: null,
      delivered: 0,
    });
    expect([...exposed].sort()).toEqual(['EX-031:holdout', 'EX-032:holdout']);
  });

  it('fired NT-002 logs its own row; fire times far in the past or future are ignored', async () => {
    const { service, rows } = setup({ now: at(MON, '21:00') });
    const res = await service.report(USER, {
      fired: [
        fired(MON, '17:00', 'NT-002'),
        fired(addDays(MON, -9), '20:00'),
        fired(TUE, '20:00'),
      ],
    });
    expect(res.fired).toBe(1);
    expect(rows.map((r) => [r.nt, r.variant])).toEqual([['NT-002', 'A']]);
  });
});
