import { abFreezeWindows, frozenBy } from './ab-governance';
import type { AbExperiment } from './keys/ab.schema';
import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
} from './keys/battle-passes.schema';
import {
  CALENDAR_WINDOWS_DEFAULTS,
  calendarWindowsSchema,
} from './keys/calendar-windows.schema';
import {
  MISSION_BOARDS_DEFAULTS,
  missionBoardsSchema,
} from './keys/mission-boards.schema';
import {
  SEASON_CALENDAR_DEFAULTS,
  seasonCalendarSchema,
} from './keys/season-calendar.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionsSchema,
} from './keys/subscriptions.schema';
import { resolvePasses } from '../battle-pass/battle-pass.rules';
import { memberCarDue, seasonMonthOf } from '../iap/subscription.rules';
import { riyadhSeasonAt } from '../clock/clock.util';

type Upgrade = (payload: unknown) => unknown;
type Migration = {
  upgrades: Record<string, Upgrade>;
  FREEZES: unknown[];
};
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261126120000-bf19LaunchCalendar.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

/** Riyadh is UTC+3 all year: 00:00 Riyadh = 21:00 UTC the day before. */
const at = (iso: string) => new Date(iso);
const LAST_MS_2026 = at('2026-12-31T20:59:59.999Z'); // 31 Dec 23:59:59.999 Riyadh
const JAN_1 = at('2026-12-31T21:00:00.000Z'); // 1 Jan 2027 00:00 Riyadh
const LAST_MS_JAN = at('2027-01-31T20:59:59.999Z'); // 31 Jan 23:59:59.999 Riyadh
const FEB_1 = at('2027-01-31T21:00:00.000Z'); // 1 Feb 2027 00:00 Riyadh

const seasons = SEASON_CALENDAR_DEFAULTS.seasons;
const passAt = (t: Date) => {
  const r = resolvePasses(BATTLE_PASSES_DEFAULTS, t);
  return {
    active: r.active?.pass.id ?? null,
    grace: r.grace?.pass.id ?? null,
    next: r.next?.pass.id ?? null,
  };
};
const exp = (over: Partial<AbExperiment>): AbExperiment => ({
  exp_id: 'EX-900',
  name: 'test',
  layer: 'LY-01',
  unit: 'user',
  state: 'draft',
  risk_tier: 'low',
  traffic_bp: 1_000,
  geos: null,
  variants: [
    { id: 'A', control: true, weight_bp: 5_000, params: {} },
    { id: 'B', control: false, weight_bp: 5_000, params: {} },
  ],
  ...over,
});
/** Freeze window ids that stop `e` from starting at `t`. */
const frozenAt = (e: AbExperiment, t: Date) =>
  abFreezeWindows(CALENDAR_WINDOWS_DEFAULTS)
    .filter(
      (w) =>
        frozenBy(e, w) &&
        Date.parse(w.from) <= t.getTime() &&
        t.getTime() < Date.parse(w.to),
    )
    .map((w) => w.id);
const medium = exp({ risk_tier: 'medium' });
const economy = exp({ layer: 'LY-02' });

describe('BF19 launch calendar (GDD 2026-11-26, Riyadh server clock)', () => {
  describe('31 Dec → 1 Jan 2027: Season 1 (soft launch) opens', () => {
    it('31 Dec 23:59:59 Riyadh is before Season 1; no pass is live yet, S1 is next', () => {
      expect(riyadhSeasonAt(LAST_MS_2026, seasons)).toBeNull();
      expect(seasonMonthOf(LAST_MS_2026, seasons)).toBeNull();
      expect(passAt(LAST_MS_2026)).toEqual({
        active: null,
        grace: null,
        next: 'S1',
      });
      expect(
        memberCarDue(
          seasonMonthOf(LAST_MS_2026, seasons),
          SUBSCRIPTIONS_DEFAULTS,
        ),
      ).toBeNull();
    });

    it('1 Jan 00:00 Riyadh (31 Dec 21:00 UTC) = Season 1, S1 test pass live, member car CAR-M01 due', () => {
      expect(riyadhSeasonAt(JAN_1, seasons)).toMatchObject({
        id: 1,
        start: '2027-01',
        months: 1,
        passes: 1,
      });
      expect(passAt(JAN_1)).toEqual({ active: 'S1', grace: null, next: 'BP1' });
      expect(
        BATTLE_PASSES_DEFAULTS.passes.find((p) => p.id === 'S1')?.test_rewards,
      ).toBe(true);
      expect(
        memberCarDue(seasonMonthOf(JAN_1, seasons), SUBSCRIPTIONS_DEFAULTS),
      ).toEqual({
        kind: 'car',
        code: 'CAR-M01',
        season: 1,
      });
    });

    it('no freeze window is open in January (soft-launch tests may start)', () => {
      expect(frozenAt(medium, JAN_1)).toEqual([]);
      expect(frozenAt(economy, JAN_1)).toEqual([]);
      expect(
        frozenAt(exp({ risk_tier: 'high', layer: 'LY-02' }), LAST_MS_JAN),
      ).toEqual([]);
    });
  });

  describe('31 Jan → 1 Feb 2027: Ramadan season + GCC launch freeze', () => {
    it('31 Jan 23:59:59 Riyadh is still Season 1 with S1 live', () => {
      expect(riyadhSeasonAt(LAST_MS_JAN, seasons)?.id).toBe(1);
      expect(passAt(LAST_MS_JAN).active).toBe('S1');
    });

    it('1 Feb 00:00 Riyadh = Season 2 "Ramadan season", month 1; BP1 live, S1 in its grace week', () => {
      expect(riyadhSeasonAt(FEB_1, seasons)).toMatchObject({
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season' },
      });
      expect(seasonMonthOf(FEB_1, seasons)).toEqual({ season: 2, month: 1 });
      expect(passAt(FEB_1)).toEqual({
        active: 'BP1',
        grace: 'S1',
        next: 'BP2',
      });
      // Season 2's member car is not named yet (Asset Catalog): nothing due.
      expect(
        memberCarDue(seasonMonthOf(FEB_1, seasons), SUBSCRIPTIONS_DEFAULTS),
      ).toBeNull();
    });

    it('GCC launch month Feb 1–28: no Medium/High starts; Low and economy-Low are untouched until Ramadan', () => {
      expect(frozenAt(medium, FEB_1)).toEqual(['gcc_launch_2027']);
      expect(frozenAt(exp({}), FEB_1)).toEqual([]);
      expect(frozenAt(economy, FEB_1)).toEqual([]);
      expect(frozenAt(medium, at('2027-02-28T20:59:59.999Z'))).toEqual([
        'gcc_launch_2027',
      ]);
      expect(frozenAt(medium, at('2027-02-28T21:00:00.000Z'))).toEqual([]);
    });

    it('Ramadan Feb 8 – Mar 10 (end day included): no economy or pricing tests', () => {
      expect(frozenAt(economy, at('2027-02-07T20:59:59.999Z'))).toEqual([]);
      expect(frozenAt(economy, at('2027-02-07T21:00:00.000Z'))).toEqual([
        'ramadan_2027',
      ]);
      expect(
        frozenAt(exp({ exp_id: 'EX-013' }), at('2027-02-07T21:00:00.000Z')),
      ).toEqual(['ramadan_2027']);
      expect(frozenAt(economy, at('2027-03-10T20:59:59.999Z'))).toEqual([
        'ramadan_2027',
      ]);
      expect(frozenAt(economy, at('2027-03-10T21:00:00.000Z'))).toEqual([]);
    });
  });

  describe('later launch months', () => {
    it('1 Mar = Season 2 month 2: BP2 live, BP1 in grace; member accessory RIM-M01 (Rims first)', () => {
      const MAR_1 = at('2027-02-28T21:00:00.000Z');
      expect(seasonMonthOf(MAR_1, seasons)).toEqual({ season: 2, month: 2 });
      expect(passAt(MAR_1)).toEqual({
        active: 'BP2',
        grace: 'BP1',
        next: null,
      });
      expect(
        SUBSCRIPTIONS_DEFAULTS.member_rewards.find((r) => r.season === 2),
      ).toMatchObject({ accessory_code: 'RIM-M01' });
    });

    it('1 Apr = Season 3 (Apr – May), then 2-month seasons repeat', () => {
      expect(
        riyadhSeasonAt(at('2027-03-31T21:00:00.000Z'), seasons),
      ).toMatchObject({
        id: 3,
        start: '2027-04',
        months: 2,
      });
      expect(riyadhSeasonAt(at('2027-03-31T20:59:59.999Z'), seasons)?.id).toBe(
        2,
      );
      expect(
        riyadhSeasonAt(at('2027-05-31T21:00:00.000Z'), seasons),
      ).toMatchObject({
        id: 4,
        start: '2027-06',
      });
    });

    it('the defaults are valid config', () => {
      expect(() =>
        seasonCalendarSchema.parse(SEASON_CALENDAR_DEFAULTS),
      ).not.toThrow();
      expect(() =>
        calendarWindowsSchema.parse(CALENDAR_WINDOWS_DEFAULTS),
      ).not.toThrow();
      expect(
        MISSION_BOARDS_DEFAULTS.passes.map((p) => [p.pass_id, p.month]),
      ).toEqual([
        ['BP1', '2027-02'],
        ['BP2', '2027-03'],
      ]);
      expect(BATTLE_PASSES_DEFAULTS.passes.map((p) => [p.id, p.month])).toEqual(
        [
          ['S1', '2027-01'],
          ['BP1', '2027-02'],
          ['BP2', '2027-03'],
        ],
      );
    });
  });
});

/** The live (dev) config before BF19: the pre-2026-11-26 launch dates. */
const OLD = {
  season_calendar: {
    seasons: [
      { id: 1, start: '2026-12', months: 1, passes: 1 },
      { id: 2, start: '2027-01', months: 2, passes: 2 },
    ],
  },
  calendar_windows: { ramadan: null, freeze_windows: [] },
};
function oldBattlePasses() {
  const p = structuredClone(BATTLE_PASSES_DEFAULTS);
  const months: Record<string, string> = {
    S1: '2026-12',
    BP1: '2027-01',
    BP2: '2027-02',
  };
  for (const pass of p.passes) pass.month = months[pass.id];
  return p;
}
function oldMissionBoards() {
  const p = structuredClone(MISSION_BOARDS_DEFAULTS);
  p.passes[0].month = '2027-01';
  p.passes[1].month = '2027-02';
  return p;
}
function oldSubscriptions() {
  return {
    ...structuredClone(SUBSCRIPTIONS_DEFAULTS),
    member_rewards: [{ season: 1, car_code: 'CAR-M01', accessory_code: null }],
  };
}

describe('migration bf19LaunchCalendar', () => {
  const up = migration.upgrades;

  it('moves every key from the old dates to the defaults, and a second run changes nothing', () => {
    const cases: [string, unknown, { parse(v: unknown): unknown }, unknown][] =
      [
        [
          'season_calendar',
          OLD.season_calendar,
          seasonCalendarSchema,
          SEASON_CALENDAR_DEFAULTS,
        ],
        [
          'battle_passes',
          oldBattlePasses(),
          battlePassesSchema,
          BATTLE_PASSES_DEFAULTS,
        ],
        [
          'mission_boards',
          oldMissionBoards(),
          missionBoardsSchema,
          MISSION_BOARDS_DEFAULTS,
        ],
        [
          'calendar_windows',
          OLD.calendar_windows,
          calendarWindowsSchema,
          CALENDAR_WINDOWS_DEFAULTS,
        ],
        [
          'subscriptions',
          oldSubscriptions(),
          subscriptionsSchema,
          SUBSCRIPTIONS_DEFAULTS,
        ],
      ];
    for (const [key, before, schema, want] of cases) {
      const next = up[key](before);
      expect([key, schema.parse(next)]).toEqual([key, want]);
      expect([key, up[key](next)]).toEqual([key, null]);
    }
  });

  it('writes the same freeze windows as the code defaults', () => {
    expect(migration.FREEZES).toEqual(CALENDAR_WINDOWS_DEFAULTS.freeze_windows);
  });

  it('keeps Live Ops edits: other freeze windows, the Ramadan dates, season names, other member rows', () => {
    const cal = up.calendar_windows({
      ramadan: {
        from: '2027-02-07T21:00:00.000Z',
        to: '2027-03-10T21:00:00.000Z',
        geos: [],
      },
      freeze_windows: [
        {
          id: 'eid',
          label: 'Eid',
          from: '2027-03-09T21:00:00.000Z',
          to: '2027-03-13T21:00:00.000Z',
          applies_to: null,
        },
        {
          id: 'gcc_launch_2027',
          label: 'old',
          from: '2026-12-31T21:00:00.000Z',
          to: '2027-01-31T21:00:00.000Z',
          applies_to: 'med_high',
        },
      ],
    }) as { ramadan: unknown; freeze_windows: { id: string; from: string }[] };
    expect(cal.ramadan).toMatchObject({ geos: [] });
    expect(cal.freeze_windows.map((w) => [w.id, w.from])).toEqual([
      ['eid', '2027-03-09T21:00:00.000Z'],
      ['gcc_launch_2027', '2027-01-31T21:00:00.000Z'],
      ['ramadan_2027', '2027-02-07T21:00:00.000Z'],
    ]);

    const named = up.season_calendar({
      seasons: [
        {
          id: 1,
          start: '2026-12',
          months: 1,
          passes: 1,
          name: { en: 'Soft launch', ar: null },
        },
        { id: 2, start: '2027-01', months: 2, passes: 2 },
        { id: 3, start: '2027-03', months: 2, passes: 2 },
        { id: 4, start: '2027-05', months: 2, passes: 2 },
      ],
    }) as { seasons: unknown[] };
    expect(seasonCalendarSchema.parse(named).seasons).toEqual([
      {
        id: 1,
        start: '2027-01',
        months: 1,
        passes: 1,
        name: { en: 'Soft launch', ar: null },
      },
      {
        id: 2,
        start: '2027-02',
        months: 2,
        passes: 2,
        name: { en: 'Ramadan season', ar: null },
      },
      { id: 3, start: '2027-04', months: 2, passes: 2 },
      { id: 4, start: '2027-06', months: 2, passes: 2 },
    ]);

    const subs = up.subscriptions({
      ...oldSubscriptions(),
      member_rewards: [
        { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
        { season: 1, car_code: 'CAR-M01', accessory_code: null },
      ],
    }) as { member_rewards: unknown[] };
    expect(subs.member_rewards).toEqual([
      { season: 1, car_code: 'CAR-M01', accessory_code: null },
      { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
    ]);
  });

  it('refuses a pass month another pass already holds', () => {
    const p = oldBattlePasses() as unknown as {
      passes: Record<string, unknown>[];
    };
    p.passes.push({ ...p.passes[2], id: 'BP3', month: '2027-03' });
    expect(() => up.battle_passes(p)).toThrow(/share 2027-03/);
  });
});
