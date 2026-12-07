import { CONFIG_REGISTRY } from './registry';
import {
  SEASON_CALENDAR_DEFAULTS,
  seasonCalendarSchema,
} from './season-calendar.schema';
import {
  ECONOMY_DEFAULTS,
  economySchema,
  upgradeStoredEconomy,
} from './economy.schema';

const S1 = { id: 1, start: '2027-01', months: 1, passes: 1 };
const RAMADAN = { id: 2, start: '2027-02', months: 2, passes: 2 };
const S3 = { id: 3, start: '2027-04', months: 2, passes: 2 };

describe('season_calendar key (B8)', () => {
  it('defaults (BF19): S1 Jan 2027 1 month 1 pass; Ramadan season Feb–Mar 2027 2 months 2 passes; S3 Apr–May', () => {
    expect(CONFIG_REGISTRY.season_calendar.schema).toBe(seasonCalendarSchema);
    expect(SEASON_CALENDAR_DEFAULTS.seasons).toEqual([
      S1,
      { ...RAMADAN, name: { en: 'Ramadan season', ar: null } },
      S3,
    ]);
    expect(seasonCalendarSchema.parse(SEASON_CALENDAR_DEFAULTS)).toEqual(
      SEASON_CALENDAR_DEFAULTS,
    );
  });

  it('accepts a season appended right after the last one', () => {
    const next = { id: 4, start: '2027-06', months: 2, passes: 2 };
    expect(
      seasonCalendarSchema.safeParse({ seasons: [S1, RAMADAN, S3, next] })
        .success,
    ).toBe(true);
  });

  it.each([
    ['an empty list', { seasons: [] }],
    ['the old first_month_key shape', { first_month_key: '2026-12' }],
    ['ids out of order', { seasons: [S1, { ...RAMADAN, id: 3 }] }],
    [
      'a gap between seasons',
      { seasons: [S1, { ...RAMADAN, start: '2027-03' }] },
    ],
    ['an overlap', { seasons: [{ ...S1, months: 2 }, RAMADAN] }],
    ['more passes than months', { seasons: [{ ...S1, passes: 2 }] }],
    ['a bad month', { seasons: [{ ...S1, start: '2027-13' }] }],
    ['an unknown field', { seasons: [{ ...S1, name: 'S1' }] }],
  ])('rejects %s', (_label, payload) => {
    expect(seasonCalendarSchema.safeParse(payload).success).toBe(false);
  });
});

describe('economy key (M03)', () => {
  it('defaults: level-up 50 RC, Base pay 10 RC, daily alert 360 RC, achievement tier 100, promotion 200, missions 15/20/35 · 35/55/80 (MF5)', () => {
    expect(CONFIG_REGISTRY.economy.schema).toBe(economySchema);
    expect(ECONOMY_DEFAULTS).toEqual({
      level_up_rc: 50,
      base_pay_rc: 10,
      rc_daily_alert: 360,
      regular_rc_per_day: 320,
      ach_tier_rc: 100,
      rank_promotion_rc: 200,
      mission_rc_table: {
        daily: { easy: 15, medium: 20, hard: 35 },
        weekly: { easy: 35, medium: 55, hard: 80 },
      },
    });
  });

  it('M22 regular_rc_per_day: 320 by default (ADM-42), kept when set, fills in when an older editor leaves it out', () => {
    const { regular_rc_per_day: _r, ...older } = ECONOMY_DEFAULTS;
    expect(economySchema.parse(older).regular_rc_per_day).toBe(320);
    expect(
      economySchema.parse({ ...ECONOMY_DEFAULTS, regular_rc_per_day: 300 })
        .regular_rc_per_day,
    ).toBe(300);
    expect(
      economySchema.safeParse({ ...ECONOMY_DEFAULTS, regular_rc_per_day: 0 })
        .success,
    ).toBe(false);
  });

  it('a pre-MF5 stored version reads with the GDD defaults filled (upgradeStored)', () => {
    const stored = { level_up_rc: 60, base_pay_rc: 10, rc_daily_alert: 360 };
    const upgraded = upgradeStoredEconomy(stored);
    expect(economySchema.parse(upgraded)).toEqual({
      ...ECONOMY_DEFAULTS,
      level_up_rc: 60,
    });
    // A stored MF5 value wins over the default.
    expect(
      upgradeStoredEconomy({ ...stored, rank_promotion_rc: 250 }),
    ).toMatchObject({ rank_promotion_rc: 250, ach_tier_rc: 100 });
  });

  it.each([
    { ach_tier_rc: -5 },
    { rank_promotion_rc: 1.5 },
    { mission_rc_table: { daily: { easy: 15, medium: 20 }, weekly: ECONOMY_DEFAULTS.mission_rc_table.weekly } },
    { mission_rc_table: { ...ECONOMY_DEFAULTS.mission_rc_table, monthly: ECONOMY_DEFAULTS.mission_rc_table.daily } },
  ])('refuses a bad MF5 value %#', (over) => {
    expect(
      economySchema.safeParse({ ...ECONOMY_DEFAULTS, ...over }).success,
    ).toBe(false);
  });

  it.each([
    { ...ECONOMY_DEFAULTS, base_pay_rc: -1 },
    { ...ECONOMY_DEFAULTS, level_up_rc: 2.5 },
    { ...ECONOMY_DEFAULTS, rc_daily_alert: 0 },
    { ...ECONOMY_DEFAULTS, milestone_rc: 5 },
  ])('rejects %o', (payload) => {
    expect(economySchema.safeParse(payload).success).toBe(false);
  });
});

describe('season_calendar names (ADM-41)', () => {
  it('a season may carry an EN name with optional AR; no name is fine', () => {
    const parsed = seasonCalendarSchema.safeParse({
      seasons: [S1, { ...RAMADAN, name: { en: 'Ramadan season' } }],
    });
    expect(parsed.success && parsed.data.seasons[1].name).toEqual({
      en: 'Ramadan season',
      ar: null,
    });
    expect(parsed.success && parsed.data.seasons[0].name).toBeUndefined();
  });
});
