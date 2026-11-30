import { ClockService } from '@/modules/clock/clock.service';
import type { RemoteConfigService } from '@/modules/config/config.service';
import { BATTLE_PASSES_DEFAULTS } from '@/modules/config/keys/battle-passes.schema';
import { ECONOMY_DEFAULTS } from '@/modules/config/keys/economy.schema';
import { SEASON_CALENDAR_DEFAULTS } from '@/modules/config/keys/season-calendar.schema';
import { itemView } from '@/modules/battle-pass/battle-pass.service';
import { InboxMessageType } from '@/modules/inbox/types/inbox.types';
import type { NotifSchedulerService } from '@/modules/notif/notif-scheduler.service';
import type {
  NotifSendService,
  SendRequest,
} from '@/modules/notif/notif-send.service';
import type { NotifTriggerService } from '@/modules/notif/notif-trigger.service';
import type { SendLogRepository } from '@/modules/notif/repositories/send-log.repository';
import { storeItem } from '@/modules/store/front/store-items';
import type {
  NotifSendersRepository,
  PassStateRow,
} from './notif-senders.repository';
import {
  NotifSendersService,
  milestoneReward,
  rcTotal,
} from './notif-senders.service';

/** BF25 scheduler senders, one Riyadh zone, against the GDD Triggers. */

const DAY = 86_400_000;
const ZONE = 'Asia/Riyadh';
const U1 = '64b000000000000000000001';
const U2 = '64b000000000000000000002';
const U3 = '64b000000000000000000003';

type Run = (ids: string[]) => Promise<void>;

function setup(now: Date) {
  const clock = new ClockService();
  jest.spyOn(clock, 'now').mockReturnValue(now);
  const keys: string[] = [];
  const scheduler = {
    addJob: jest.fn(),
    // One zone: the bucket runs when its target matured within the window.
    localBuckets: jest.fn(
      async (
        key: string | ((z: string) => string),
        _fallback: string,
        targetOf: (z: string) => Date,
        window: number | ((z: string) => number),
        pageOf: (after: string | null, limit: number) => Promise<string[]>,
        run: Run,
      ) => {
        const t = targetOf(ZONE);
        const w = typeof window === 'function' ? window(ZONE) : window;
        if (now < t || now.getTime() - t.getTime() > w) return;
        keys.push(typeof key === 'function' ? key(ZONE) : key);
        const ids = await pageOf(null, 500);
        if (ids.length) await run(ids);
      },
    ),
  };
  const sent: SendRequest[] = [];
  const send = {
    sendMany: jest.fn(async (r: SendRequest[]) => {
      sent.push(...r);
      return [];
    }),
  };
  const trigger = { writeInbox: jest.fn(async () => undefined) };
  const repo = {
    activeSeason: jest.fn(),
    weeklyMissions: jest.fn(),
    progressPage: jest.fn(),
    weeklyProgress: jest.fn(),
    lastOpened: jest.fn(),
    passStates: jest.fn(),
    activeSince: jest.fn(),
  };
  const sendLog = { recentByUsers: jest.fn(async () => new Map()) };
  const cfg: Record<string, unknown> = {
    economy: ECONOMY_DEFAULTS,
    battle_passes: BATTLE_PASSES_DEFAULTS,
    season_calendar: SEASON_CALENDAR_DEFAULTS,
    earned_editions: { items: [] },
  };
  const config = { get: jest.fn(async (k: string) => cfg[k]) };
  const svc = new NotifSendersService(
    scheduler as unknown as NotifSchedulerService,
    send as unknown as NotifSendService,
    trigger as unknown as NotifTriggerService,
    repo as unknown as NotifSendersRepository,
    sendLog as unknown as SendLogRepository,
    config as unknown as RemoteConfigService,
    clock,
  );
  return { svc, scheduler, sent, trigger, repo, sendLog, cfg, keys };
}

const state = (
  userId: string,
  tier: number,
  idleDays: number,
  now: Date,
  premium = false,
): PassStateRow => ({
  userId,
  bpxp: tier * 170,
  tiersBought: 0,
  premium,
  updatedAt: new Date(now.getTime() - idleDays * DAY),
});

describe('BF25 senders join the notification tick', () => {
  it('registers NT-003, NT-007, NT-022 and NT-028', () => {
    const { svc, scheduler } = setup(new Date());
    svc.onModuleInit();
    expect(scheduler.addJob.mock.calls.map((c) => c[0])).toEqual([
      'NT-003',
      'NT-007',
      'NT-022',
      'NT-028',
    ]);
  });
});

describe('BF25 NT-003 Weekly Contracts expiring', () => {
  // Season from Fri 2027-01-01 (Riyadh); week 2 ends Fri 01-15 00:00 Riyadh.
  const season = {
    seasonId: 1,
    startDate: new Date('2027-01-01T00:00:00+03:00'),
    endDate: new Date('2027-03-01T00:00:00+03:00'),
    totalWeeks: 8,
  };
  const W = (missionId: number, week: number, difficulty = 'MEDIUM') => ({
    missionId,
    week,
    target: 5,
    difficulty,
  });
  const weekly = [W(1, 1), W(2, 1), W(3, 2, 'EASY'), W(4, 2), W(5, 2, 'HARD')];
  const at10 = new Date('2027-01-14T07:15:00Z'); // Thu 10:15 Riyadh

  function arrange(now: Date) {
    const s = setup(now);
    s.repo.activeSeason.mockResolvedValue(season);
    s.repo.weeklyMissions.mockResolvedValue(weekly);
    s.repo.progressPage.mockResolvedValue([U1, U2, U3]);
    s.repo.weeklyProgress.mockResolvedValue(
      new Map([
        // finished a weekly last week; 3 open: due
        [U1, [{ missionId: 1, status: 'CLAIMED', count: 5 }]],
        // finished 2 of 3 this week: 1 open, not due
        [
          U2,
          [
            { missionId: 3, status: 'COMPLETED', count: 5 },
            { missionId: 4, status: 'CLAIMED', count: 5 },
          ],
        ],
        // in the audience but lapsed (last open 8 days ago)
        [U3, [{ missionId: 2, status: 'CLAIMED', count: 5 }]],
      ]),
    );
    s.repo.lastOpened.mockResolvedValue(
      new Map([
        [U1, new Date(now.getTime() - DAY)],
        [U2, new Date(now.getTime() - DAY)],
        [U3, new Date(now.getTime() - 8 * DAY)],
      ]),
    );
    return s;
  }

  it('10:00 local the day before the reset: n_left and rc_total, expires at the reset', async () => {
    const { svc, sent, keys } = arrange(at10);
    await svc.weeklyContracts();
    expect(keys).toEqual(['nt003:1:w2']);
    expect(sent).toEqual([
      {
        userId: U1,
        nt: 'NT-003',
        variant: 'A',
        triggerRef: 'contracts:1:w2',
        vars: { n_left: 3, rc_total: 35 + 55 + 80 },
        expiresAt: '2027-01-14T21:00:00.000Z',
      },
    ]);
  });

  it('nothing before 10:00 local or earlier in the week', async () => {
    for (const now of [
      new Date('2027-01-14T06:00:00Z'), // 09:00 Riyadh
      new Date('2027-01-12T09:00:00Z'),
    ]) {
      const { svc, sent } = arrange(now);
      await svc.weeklyContracts();
      expect(sent).toEqual([]);
    }
  });

  it('nothing with no active season', async () => {
    const { svc, repo, sent } = setup(at10);
    repo.activeSeason.mockResolvedValue(null);
    await svc.weeklyContracts();
    expect(sent).toEqual([]);
  });

  it('nt003DueAt: the send time for a due Captain (NT-001 collision), else null', async () => {
    const now = new Date('2027-01-12T09:00:00Z');
    const { svc } = arrange(now);
    await expect(svc.nt003DueAt(U1, ZONE)).resolves.toEqual(
      new Date('2027-01-14T07:00:00.000Z'),
    );
    await expect(svc.nt003DueAt(U2, ZONE)).resolves.toBeNull();
  });

  it('rc_total = the weekly RC table by difficulty', () => {
    expect(
      rcTotal(
        [W(1, 1, 'EASY'), W(2, 1, 'HARD')],
        ECONOMY_DEFAULTS.mission_rc_table,
      ),
    ).toBe(115);
  });
});

describe('BF25 NT-007 BP milestone within reach', () => {
  // S1 pass: January 2027; 19:05 Riyadh on 2027-01-20.
  const now = new Date('2027-01-20T16:05:00Z');

  it('1–2 tiers from T3 / T20 / T30, idle 3+ days: one push per pass milestone', async () => {
    const { svc, repo, sent, keys } = setup(now);
    repo.passStates.mockResolvedValue([
      state(U1, 2, 4, now), // 1 from T3
      state(U2, 18, 1, now), // 2 from T20 but active yesterday
      state(U3, 10, 5, now), // not near a milestone
    ]);
    await svc.milestoneInReach();
    expect(keys).toEqual(['nt007:S1:2027-01-20']);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      userId: U1,
      nt: 'NT-007',
      triggerRef: 'bpm:S1:T3',
      vars: {
        milestone_name: 'Tier 3 reward',
        tiers_left: 1,
        reward_name: itemView('CAR-035').name,
      },
    });
  });

  it('skipped when NT-006 showed this week', async () => {
    const { svc, repo, sendLog, sent } = setup(now);
    repo.passStates.mockResolvedValue([state(U1, 29, 4, now)]);
    sendLog.recentByUsers.mockResolvedValue(
      new Map([[U1, [{ nt: 'NT-006', at: new Date(now.getTime() - DAY) }]]]),
    );
    await svc.milestoneInReach();
    expect(sent).toEqual([]);
  });

  it('nothing before the evening slot', async () => {
    const { svc, repo, sent } = setup(new Date('2027-01-20T12:00:00Z'));
    repo.passStates.mockResolvedValue([state(U1, 2, 4, now)]);
    await svc.milestoneInReach();
    expect(sent).toEqual([]);
  });

  it('reward_name: free item; Premium item on a blank free tier only when owned', () => {
    const pass = { ...BATTLE_PASSES_DEFAULTS.passes[0] };
    pass.tiers = pass.tiers.map((t) =>
      t.tier === 20 ? { ...t, free: null } : t,
    );
    expect(milestoneReward(pass, 30, false)).toBe(itemView('UGL-031').name);
    expect(milestoneReward(pass, 20, false)).toBeNull();
    expect(milestoneReward(pass, 20, true)).toBe(
      itemView(pass.tiers[19].premium).name,
    );
  });
});

describe('BF25 NT-028 Grace week open', () => {
  // S1 ends 2027-02-01 00:00 Riyadh; grace day 1 12:00 Riyadh = 09:00Z.
  const now = new Date('2027-02-01T09:10:00Z');

  it('Inbox + push to participants with 1 <= tier < 30', async () => {
    const { svc, repo, sent, trigger, keys } = setup(now);
    repo.passStates.mockResolvedValue([
      state(U1, 12, 1, now),
      state(U2, 30, 1, now),
      state(U3, 0, 1, now),
    ]);
    await svc.graceOpen();
    expect(keys).toEqual(['nt028:S1']);
    expect(trigger.writeInbox).toHaveBeenCalledWith({
      userId: U1,
      type: InboxMessageType.BP_GRACE,
      sourceRef: 'grace:S1',
      vars: { season_no: 1 },
    });
    expect(trigger.writeInbox).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([
      {
        userId: U1,
        nt: 'NT-028',
        variant: 'A',
        triggerRef: 'grace:S1',
        vars: { season_no: 1 },
        expiresAt: '2027-02-07T21:00:00.000Z',
      },
    ]);
  });

  it('not before 12:00 local on grace day 1', async () => {
    const { svc, repo, sent } = setup(new Date('2027-02-01T08:00:00Z'));
    repo.passStates.mockResolvedValue([state(U1, 12, 1, now)]);
    await svc.graceOpen();
    expect(sent).toEqual([]);
  });
});

describe('BF25 NT-022 Earned Edition release', () => {
  const golive = '2027-02-10T12:00:00.000Z';
  const row = { item: 'TRL-005', price_rc: 7500, golive_at: golive };

  it('at golive: Inbox + push to Captains active in 14 days, 7 d expiry', async () => {
    const now = new Date('2027-02-10T12:05:00Z');
    const { svc, repo, cfg, sent, trigger } = setup(now);
    cfg.earned_editions = { items: [row, { item: 'TRL-006', price_rc: 5000 }] };
    repo.activeSince.mockResolvedValue([U1]);
    await svc.earnedEditionRelease();
    expect(repo.activeSince.mock.calls[0][0]).toEqual(
      new Date(now.getTime() - 14 * DAY),
    );
    const name = storeItem('TRL-005')!.name;
    const ref = `ee:TRL-005:${Date.parse(golive)}`;
    expect(trigger.writeInbox).toHaveBeenCalledWith({
      userId: U1,
      type: InboxMessageType.EARNED_EDITION,
      sourceRef: ref,
      vars: { ee_name: name, price_rc: '7,500' },
      deeplink: 'sultanx://store/earned/TRL-005',
    });
    expect(sent).toEqual([
      {
        userId: U1,
        nt: 'NT-022',
        variant: 'A',
        triggerRef: ref,
        vars: { ee_name: name, price_rc: '7,500', id: 'TRL-005' },
        expiresAt: '2027-02-17T12:00:00.000Z',
      },
    ]);
  });

  it('nothing before golive, long after it, or for rows without one', async () => {
    for (const now of [
      new Date('2027-02-10T11:00:00Z'),
      new Date('2027-02-10T19:00:00Z'),
    ]) {
      const { svc, repo, cfg, sent } = setup(now);
      cfg.earned_editions = { items: [row] };
      repo.activeSince.mockResolvedValue([U1]);
      await svc.earnedEditionRelease();
      expect(sent).toEqual([]);
    }
  });
});
