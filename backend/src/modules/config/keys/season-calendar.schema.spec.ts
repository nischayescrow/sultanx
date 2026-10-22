import { CONFIG_REGISTRY } from './registry';
import {
  SEASON_CALENDAR_DEFAULTS,
  seasonCalendarSchema,
} from './season-calendar.schema';
import { ECONOMY_DEFAULTS, economySchema } from './economy.schema';

const S1 = { id: 1, start: '2026-12', months: 1, passes: 1 };
const RAMADAN = { id: 2, start: '2027-01', months: 2, passes: 2 };

describe('season_calendar key (B8)', () => {
  it('defaults: S1 Dec 2026 1 month 1 pass; Ramadan Jan 2027 2 months 2 passes', () => {
    expect(CONFIG_REGISTRY.season_calendar.schema).toBe(seasonCalendarSchema);
    expect(SEASON_CALENDAR_DEFAULTS.seasons).toEqual([S1, RAMADAN]);
    expect(seasonCalendarSchema.parse(SEASON_CALENDAR_DEFAULTS)).toEqual(
      SEASON_CALENDAR_DEFAULTS,
    );
  });

  it('accepts a season appended right after the last one', () => {
    const next = { id: 3, start: '2027-03', months: 2, passes: 2 };
    expect(
      seasonCalendarSchema.safeParse({ seasons: [S1, RAMADAN, next] }).success,
    ).toBe(true);
  });

  it.each([
    ['an empty list', { seasons: [] }],
    ['the old first_month_key shape', { first_month_key: '2026-12' }],
    ['ids out of order', { seasons: [S1, { ...RAMADAN, id: 3 }] }],
    [
      'a gap between seasons',
      { seasons: [S1, { ...RAMADAN, start: '2027-02' }] },
    ],
    ['an overlap', { seasons: [{ ...S1, months: 2 }, RAMADAN] }],
    ['more passes than months', { seasons: [{ ...S1, passes: 2 }] }],
    ['a bad month', { seasons: [{ ...S1, start: '2026-13' }] }],
    ['an unknown field', { seasons: [{ ...S1, name: 'S1' }] }],
  ])('rejects %s', (_label, payload) => {
    expect(seasonCalendarSchema.safeParse(payload).success).toBe(false);
  });
});

describe('economy key (M03)', () => {
  it('defaults: level-up 50 RC, Base pay 10 RC, daily alert 360 RC', () => {
    expect(CONFIG_REGISTRY.economy.schema).toBe(economySchema);
    expect(ECONOMY_DEFAULTS).toEqual({
      level_up_rc: 50,
      base_pay_rc: 10,
      rc_daily_alert: 360,
    });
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
      seasons: [
        { ...SEASON_CALENDAR_DEFAULTS.seasons[0] },
        {
          ...SEASON_CALENDAR_DEFAULTS.seasons[1],
          name: { en: 'Ramadan season' },
        },
      ],
    });
    expect(parsed.success && parsed.data.seasons[1].name).toEqual({
      en: 'Ramadan season',
      ar: null,
    });
    expect(parsed.success && parsed.data.seasons[0].name).toBeUndefined();
  });
});
