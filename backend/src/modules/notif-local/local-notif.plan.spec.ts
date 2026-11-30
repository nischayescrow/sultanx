import { NOTIF_GUARDRAILS_DEFAULTS } from '@/modules/config/keys/notif-guardrails.schema';
import {
  addDays,
  localInstant,
  type RecentPush,
} from '@/modules/notif/notif-policy';
import {
  allCategoriesOn,
  SuppressReason,
} from '@/modules/notif/types/notif.types';
import {
  activeDays,
  type LocalPlanInput,
  NT_CONTRACTS,
  NT_DAILY_REWARD,
  NT_WEEKLY_CONTRACTS,
  nt001Copy,
  nt003InDay,
  type PlanDay,
  planLocal,
  typicalHour,
} from './local-notif.plan';

const TZ = 'Asia/Riyadh';
/** Monday 2026-11-23 = Daily Reward Day 1. */
const MON = '2026-11-23';
const at = (date: string, hhmm: string) => localInstant(date, hhmm, TZ);

const REWARDS: Record<number, { rc: number; name: string | null }> = {
  1: { rc: 150, name: '150 RC' },
  2: { rc: 0, name: '2× LXP boost (2 h)' },
  3: { rc: 0, name: 'Desert Smoke' },
  4: { rc: 200, name: '200 RC' },
  5: { rc: 0, name: 'Falcon GT rental (30 min)' },
  6: { rc: 0, name: '2× LXP boost (2 h)' },
  7: { rc: 0, name: 'Gold Rim' },
};

function day(i: number, over: Partial<PlanDay> = {}): PlanDay {
  const dayKey = addDays(MON, i);
  const n = (i % 7) + 1;
  return {
    dayKey,
    day: n,
    startsAt: at(dayKey, '00:00'),
    endsAt: at(addDays(dayKey, 1), '00:00'),
    rc: REWARDS[n].rc,
    rewardName: REWARDS[n].name,
    claimed: false,
    claimedBeforeInWeek: 0,
    ...over,
  };
}

/** Session starts at `hhmm` on the `count` days before Monday. */
const starts = (count: number, hhmm = '19:00') =>
  Array.from({ length: count }, (_, i) => at(addDays(MON, -1 - i), hhmm));

function input(over: Partial<LocalPlanInput> = {}): LocalPlanInput {
  return {
    now: at(MON, '10:00'),
    zone: TZ,
    guardrails: NOTIF_GUARDRAILS_DEFAULTS,
    ramadan: false,
    killSwitch: { global_enabled: true, categories: allCategoriesOn() },
    pushEnabled: true,
    categories: allCategoriesOn(),
    fatigued: false,
    // Two active days: NT-002 is not eligible unless a test adds more.
    sessionStarts: starts(2),
    lastSeenAt: at(MON, '09:30'),
    history: [],
    days: [day(0)],
    dailyMissionsDoneToday: false,
    timeArm: null,
    copyArm: null,
    ...over,
  };
}

const only = (plan: ReturnType<typeof planLocal>, nt: string) =>
  plan.entries.filter((e) => e.nt === nt);
const skipOf = (plan: ReturnType<typeof planLocal>, nt: string, key = MON) =>
  plan.skipped.find((s) => s.nt === nt && s.dayKey === key)?.reason;

describe('BF17 typical hour (median of the last 14 days of session starts)', () => {
  const now = at(MON, '10:00');

  it('takes the local hour of each start; an even count takes the lower middle', () => {
    const s = [
      at(addDays(MON, -1), '18:40'),
      at(addDays(MON, -2), '21:10'),
      at(addDays(MON, -3), '19:05'),
      at(addDays(MON, -4), '22:00'),
    ];
    expect(typicalHour(s, now, TZ)).toBe(19);
    expect(typicalHour(s.slice(0, 3), now, TZ)).toBe(19);
    // The same instants read in UTC are 3 hours earlier.
    expect(typicalHour(s.slice(0, 3), now, 'UTC')).toBe(16);
  });

  it('ignores starts older than 14 days or in the future; none → null', () => {
    const s = [at(addDays(MON, -15), '07:00'), at(addDays(MON, 1), '07:00')];
    expect(typicalHour(s, now, TZ)).toBeNull();
    expect(typicalHour([], now, TZ)).toBeNull();
    expect(typicalHour([...s, at(addDays(MON, -13), '08:15')], now, TZ)).toBe(
      8,
    );
  });

  it('active days count distinct local days in the 7 days before', () => {
    const s = [
      at(addDays(MON, -1), '10:00'),
      at(addDays(MON, -1), '22:00'),
      at(addDays(MON, -3), '10:00'),
      at(addDays(MON, -8), '10:00'),
    ];
    expect(activeDays(s, at(MON, '18:00'), TZ, 7)).toBe(2);
  });
});

describe('BF17 NT-001 schedule time (EX-031)', () => {
  it('A / no test: 20:00 local on the server day, gone at the next reset', () => {
    const [e] = only(planLocal(input()), NT_DAILY_REWARD);
    expect(e.fireAt).toEqual(at(MON, '20:00'));
    expect(e.expiresAt).toEqual(at(addDays(MON, 1), '00:00'));
    expect(e.dayKey).toBe(MON);
    expect(e.show).toBe(true);
    expect(e.rcDay).toBe(true);
    expect(e.deeplink).toBe('home/daily_bonus');
  });

  it('20:00 is the Captain’s own clock (device zone)', () => {
    const zone = 'Africa/Cairo';
    const plan = planLocal(input({ zone }));
    expect(only(plan, NT_DAILY_REWARD)[0].fireAt).toEqual(
      localInstant(MON, '20:00', zone),
    );
  });

  it('B: the player-typical hour; without history it stays at 20:00', () => {
    const b = planLocal(input({ timeArm: 'B' }));
    expect(only(b, NT_DAILY_REWARD)[0].fireAt).toEqual(at(MON, '19:00'));
    const none = planLocal(input({ timeArm: 'B', sessionStarts: [] }));
    expect(only(none, NT_DAILY_REWARD)[0].fireAt).toEqual(at(MON, '20:00'));
  });

  it('plans one NT-001 per unclaimed day ahead', () => {
    const plan = planLocal(input({ days: [0, 1, 2].map((i) => day(i)) }));
    expect(only(plan, NT_DAILY_REWARD).map((e) => e.dayKey)).toEqual([
      MON,
      addDays(MON, 1),
      addDays(MON, 2),
    ]);
  });
});

describe('BF17 NT-001 copy (A on RC days, B week progress, Fallback)', () => {
  it('RC day, A: day and base RC', () => {
    expect(nt001Copy(day(0), 'A')).toEqual({
      variant: 'A',
      title: 'Your Daily Reward is waiting',
      body: 'Day 1 pays 150 RC. Collect before the daily reset.',
    });
    expect(nt001Copy(day(3), null)?.body).toBe(
      'Day 4 pays 200 RC. Collect before the daily reset.',
    );
  });

  it('RC day, B: days claimed this week and today’s RC', () => {
    expect(nt001Copy(day(3, { claimedBeforeInWeek: 2 }), 'B')).toEqual({
      variant: 'B',
      title: 'Week progress',
      body: "2 of 7 days claimed this week. Today's 200 RC is waiting.",
    });
  });

  it('days 2/3/5/6/7 use the Fallback in every arm', () => {
    for (const i of [1, 2, 4, 5, 6]) {
      for (const arm of [null, 'A', 'B', 'holdout']) {
        const c = nt001Copy(day(i), arm)!;
        expect(c.variant).toBe('C');
        expect(c.body).toBe(
          `Today's reward: ${REWARDS[i + 1].name}. Collect before the daily reset.`,
        );
      }
    }
  });

  it('the plan carries the arm copy and flags RC days', () => {
    const plan = planLocal(
      input({
        copyArm: 'B',
        days: [day(0), day(1, { claimedBeforeInWeek: 1 })],
      }),
    );
    const [mon, tue] = only(plan, NT_DAILY_REWARD);
    expect([mon.variant, mon.rcDay]).toEqual(['B', true]);
    expect(mon.body).toBe(
      "0 of 7 days claimed this week. Today's 150 RC is waiting.",
    );
    expect([tue.variant, tue.rcDay]).toEqual(['C', false]);
  });
});

describe('BF17 NT-001 skip rules (Triggers)', () => {
  it('claimed today → nothing today, tomorrow still planned', () => {
    const plan = planLocal(
      input({ days: [day(0, { claimed: true }), day(1)] }),
    );
    expect(skipOf(plan, NT_DAILY_REWARD)).toBe('claimed');
    expect(only(plan, NT_DAILY_REWARD).map((e) => e.dayKey)).toEqual([
      addDays(MON, 1),
    ]);
  });

  it('20:00 already passed → past', () => {
    const plan = planLocal(input({ now: at(MON, '20:30') }));
    expect(skipOf(plan, NT_DAILY_REWARD)).toBe('past');
  });

  it('played within 7 days: the send stops 7 days after the last play', () => {
    const lastSeenAt = at(addDays(MON, -5), '19:00');
    const plan = planLocal(
      input({ lastSeenAt, days: [0, 1, 2].map((i) => day(i)) }),
    );
    expect(only(plan, NT_DAILY_REWARD).map((e) => e.dayKey)).toEqual([
      MON,
      addDays(MON, 1),
    ]);
    expect(skipOf(plan, NT_DAILY_REWARD, addDays(MON, 2))).toBe(
      'not_played_7d',
    );
  });

  it('a day with nothing to give gets no reminder', () => {
    const plan = planLocal(
      input({ days: [day(2, { rewardName: null }), day(1)] }),
    );
    expect(skipOf(plan, NT_DAILY_REWARD, addDays(MON, 2))).toBe(
      'nothing_to_claim',
    );
  });

  it('opt-outs: economy category, master toggle, kill switch', () => {
    const off = { ...allCategoriesOn(), economy: false };
    for (const over of [
      { categories: off },
      { pushEnabled: false },
      { killSwitch: { global_enabled: false, categories: allCategoriesOn() } },
      { killSwitch: { global_enabled: true, categories: off } },
    ]) {
      const plan = planLocal(input(over));
      expect(only(plan, NT_DAILY_REWARD)).toEqual([]);
      expect(skipOf(plan, NT_DAILY_REWARD)).toBe(SuppressReason.OPT_OUT);
    }
  });

  it('quiet hours: NT-001 is excluded, not moved', () => {
    const guardrails = {
      ...NOTIF_GUARDRAILS_DEFAULTS,
      quiet_hours: { start: '19:30', end: '09:00' },
    };
    const plan = planLocal(input({ guardrails }));
    expect(only(plan, NT_DAILY_REWARD)).toEqual([]);
    expect(skipOf(plan, NT_DAILY_REWARD)).toBe(SuppressReason.QUIET);
  });

  it('daily cap reached today → capped; the next day is planned', () => {
    const history: RecentPush[] = [
      { nt: 'NT-010', at: at(MON, '09:10'), capExempt: false, priorityBand: 3 },
      { nt: 'NT-020', at: at(MON, '09:20'), capExempt: false, priorityBand: 3 },
    ];
    const plan = planLocal(input({ history, days: [day(0), day(1)] }));
    expect(skipOf(plan, NT_DAILY_REWARD)).toBe(SuppressReason.CAP);
    expect(only(plan, NT_DAILY_REWARD).map((e) => e.dayKey)).toEqual([
      addDays(MON, 1),
    ]);
  });

  it('planned sends count toward the weekly cap', () => {
    const plan = planLocal(
      input({
        lastSeenAt: at(MON, '09:30'),
        days: [0, 1, 2, 3, 4, 5, 6].map((i) => day(i)),
      }),
    );
    expect(only(plan, NT_DAILY_REWARD)).toHaveLength(
      NOTIF_GUARDRAILS_DEFAULTS.weekly_cap,
    );
    expect(skipOf(plan, NT_DAILY_REWARD, addDays(MON, 6))).toBe(
      SuppressReason.CAP,
    );
  });
});

describe('BF17 NT-002 (daily reset + typical hour)', () => {
  const active = { sessionStarts: starts(5, '17:00') };

  it('fires at the typical hour; 18:00 without history; no copy variables', () => {
    const [e] = only(planLocal(input(active)), NT_CONTRACTS);
    expect(e.fireAt).toEqual(at(MON, '17:00'));
    expect(e.expiresAt).toEqual(at(addDays(MON, 1), '00:00'));
    expect(e.deeplink).toBe('missions/daily');
    expect(e.rcDay).toBe(false);
    expect(e.title.includes('{')).toBe(false);
  });

  it('needs 3 active days of the last 7', () => {
    const plan = planLocal(input({ sessionStarts: starts(2, '17:00') }));
    expect(only(plan, NT_CONTRACTS)).toEqual([]);
    expect(skipOf(plan, NT_CONTRACTS)).toBe('not_active_3_of_7');
  });

  it('today’s daily missions done → nothing today only', () => {
    const plan = planLocal(
      input({
        ...active,
        dailyMissionsDoneToday: true,
        days: [day(0), day(1)],
      }),
    );
    expect(skipOf(plan, NT_CONTRACTS)).toBe('missions_done');
    expect(only(plan, NT_CONTRACTS).map((e) => e.dayKey)).toEqual([
      addDays(MON, 1),
    ]);
  });

  it('any other push in the 4 hours before → skipped', () => {
    const history: RecentPush[] = [
      { nt: 'NT-020', at: at(MON, '14:00'), capExempt: false, priorityBand: 3 },
    ];
    const plan = planLocal(input({ ...active, history }));
    expect(skipOf(plan, NT_CONTRACTS)).toBe('push_in_last_4h');
  });

  it('the typical-hour fallback is 18:00', () => {
    const fiveDays = Array.from({ length: 5 }, (_, i) =>
      at(addDays(MON, -1 - i), '18:59'),
    );
    const [e] = only(
      planLocal(input({ sessionStarts: fiveDays })),
      NT_CONTRACTS,
    );
    expect(e.fireAt).toEqual(at(MON, '18:00'));
  });

  it('quiet hours: shifted to the quiet end while the day lasts', () => {
    const guardrails = {
      ...NOTIF_GUARDRAILS_DEFAULTS,
      quiet_hours: { start: '16:00', end: '17:30' },
    };
    const [e] = only(planLocal(input({ ...active, guardrails })), NT_CONTRACTS);
    expect(e.fireAt).toEqual(at(MON, '17:30'));
  });

  it('Ramadan: moved into 19:30–23:30; NT-001 at 20:00 is already inside', () => {
    const plan = planLocal(input({ ...active, ramadan: true }));
    expect(only(plan, NT_CONTRACTS)[0].fireAt).toEqual(at(MON, '19:30'));
    expect(only(plan, NT_DAILY_REWARD)[0].fireAt).toEqual(at(MON, '20:00'));
  });

  it('the NT-002 slot does not block the higher-priority NT-001', () => {
    const plan = planLocal(input(active));
    expect(plan.entries.map((e) => e.nt)).toEqual([
      NT_CONTRACTS,
      NT_DAILY_REWARD,
    ]);
  });
});

describe('BF17 holdout (AB #19: exposed at the same point, nothing shown)', () => {
  it('global holdout while either NT-001 test runs: planned, show=false', () => {
    for (const over of [{ timeArm: 'holdout' }, { copyArm: 'holdout' }]) {
      const [e] = only(planLocal(input(over)), NT_DAILY_REWARD);
      expect(e.fireAt).toEqual(at(MON, '20:00'));
      expect(e.show).toBe(false);
    }
  });

  it('a hidden entry does not use a cap or slot', () => {
    const plan = planLocal(
      input({
        timeArm: 'holdout',
        days: [0, 1, 2, 3, 4, 5, 6].map((i) => day(i)),
      }),
    );
    expect(only(plan, NT_DAILY_REWARD)).toHaveLength(7);
  });

  it('no test running: the global holdout still gets NT-001', () => {
    const [e] = only(planLocal(input()), NT_DAILY_REWARD);
    expect(e.show).toBe(true);
  });
});

describe('BF25 NT-001 vs NT-003 (collision: NT-003 wins)', () => {
  it('NT-003 due today (server scheduler): no NT-001 that day, the next day keeps it', () => {
    const plan = planLocal(
      input({ days: [day(0), day(1)], nt003At: at(MON, '10:00') }),
    );
    expect(skipOf(plan, NT_DAILY_REWARD)).toBe('nt003_today');
    expect(only(plan, NT_DAILY_REWARD).map((e) => e.dayKey)).toEqual([
      addDays(MON, 1),
    ]);
  });

  it('NT-003 already sent today counts the same', () => {
    const sent: RecentPush = {
      nt: NT_WEEKLY_CONTRACTS,
      triggerRef: 'contracts:1:w2',
      at: at(MON, '09:00'),
      capExempt: false,
      priorityBand: 1,
    };
    expect(skipOf(planLocal(input({ history: [sent] })), NT_DAILY_REWARD)).toBe(
      'nt003_today',
    );
  });

  it('no NT-003 (or another day): NT-001 as before', () => {
    expect(
      only(planLocal(input({ nt003At: null })), NT_DAILY_REWARD),
    ).toHaveLength(1);
    expect(
      nt003InDay(day(0), {
        history: [],
        nt003At: at(addDays(MON, 1), '10:00'),
      }),
    ).toBe(false);
  });
});
