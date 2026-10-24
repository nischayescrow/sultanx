import { AssetType } from '@/modules/assetData/schemas/assetData.schema';
import {
  DAILY_REWARD_WEEKS_DEFAULTS,
  dailyRewardWeeksSchema,
  isoWeekOf,
  mondayOfIsoWeek,
} from './daily-reward-weeks.schema';

const valid = () => structuredClone(DAILY_REWARD_WEEKS_DEFAULTS);
const entry = (iso_week: string, d7 = 'TRL-900') => ({
  iso_week,
  day3: { item_id: 'TRL-901', name: { en: 'A', ar: null }, asset_ref: null },
  day5: { car_id: 'CAR-031', minutes: 30 },
  day7: { item_id: d7, name: { en: 'C', ar: null }, asset_ref: null },
});
const issues = (payload: unknown) => {
  const res = dailyRewardWeeksSchema.safeParse(payload);
  return res.success ? [] : res.error.issues.map((i) => i.message);
};

describe('daily_reward_weeks config key (DR R4, R12, Weekly Items)', () => {
  it('defaults: the 8 Launch weeks of the Weekly Items sheet, no start, no weeks', () => {
    const parsed = dailyRewardWeeksSchema.parse(valid());
    expect(parsed.launch_start).toBeNull();
    expect(parsed.weeks).toEqual([]);
    expect(parsed.launch_weeks.map((w) => w.day7.item_id)).toEqual([
      'TRL-021',
      'DEC-021',
      'UGL-014',
      'PDC-012',
      'TRL-037',
      'DEC-033',
      'UGL-022',
      'PDC-019',
    ]);
    // "Decal Pack (×3 Rare)" is one single decal (user decision 2026-10-23).
    expect(parsed.launch_weeks[3].day3).toMatchObject({
      item_id: 'DEC-022',
      name: { en: 'Sand Dune Decal (Rare)' },
    });
    expect(parsed.launch_weeks[7].day3).toMatchObject({
      item_id: 'DEC-034',
      name: { en: 'City Lights Decal (Rare)' },
    });
  });

  it('ISO weeks: Monday ↔ YYYY-Www, week 53 only in long years', () => {
    expect(isoWeekOf('2026-10-19')).toBe('2026-W43');
    expect(isoWeekOf('2026-12-28')).toBe('2026-W53');
    expect(isoWeekOf('2027-01-04')).toBe('2027-W01');
    expect(mondayOfIsoWeek('2026-W43')).toBe('2026-10-19');
    expect(mondayOfIsoWeek('2026-W53')).toBe('2026-12-28');
    expect(mondayOfIsoWeek('2027-W53')).toBeNull();
    expect(mondayOfIsoWeek('2026-43')).toBeNull();
  });

  it('launch_start must be a Monday; launch weeks run 1..n', () => {
    expect(issues({ ...valid(), launch_start: '2026-10-20' })).toContain(
      'launch_start must be a Monday',
    );
    expect(issues({ ...valid(), launch_start: '2026-10-19' })).toEqual([]);
    const cfg = valid();
    cfg.launch_weeks[1].week = 3;
    expect(issues(cfg)).toHaveLength(1);
  });

  it('one entry per ISO week; a real ISO week; not inside the Launch weeks', () => {
    expect(issues({ ...valid(), weeks: [entry('2027-W53')] })).toContain(
      'no such ISO week',
    );
    expect(
      issues({
        ...valid(),
        weeks: [entry('2027-W02'), entry('2027-W02', 'TRL-903')],
      }),
    ).toContain('2027-W02 is listed twice');
    // Launch 2026-10-19 → Launch weeks W43…W50; W50 is taken, W51 is free.
    expect(
      issues({
        ...valid(),
        launch_start: '2026-10-19',
        weeks: [entry('2026-W50')],
      }),
    ).toContain('2026-W50 is a Launch week');
    expect(
      issues({
        ...valid(),
        launch_start: '2026-10-19',
        weeks: [entry('2026-W51')],
      }),
    ).toEqual([]);
  });

  it('a Day 7 exclusive appears once in the whole key (never given again)', () => {
    // Reusing a Launch week exclusive in a later week.
    expect(
      issues({ ...valid(), weeks: [entry('2027-W10', 'TRL-021')] }),
    ).toEqual([
      'Day 7 exclusive TRL-021 is used more than once',
      'Day 7 exclusive TRL-021 is used more than once',
    ]);
    // An exclusive also used on a Day 3 elsewhere.
    const cfg = { ...valid(), weeks: [entry('2027-W10')] };
    cfg.weeks[0].day3.item_id = 'PDC-019';
    expect(issues(cfg)).toContain(
      'Day 7 exclusive PDC-019 is used more than once',
    );
    // Day 3 items may repeat.
    expect(
      issues({
        ...valid(),
        weeks: [entry('2027-W10'), entry('2027-W11', 'TRL-903')],
      }),
    ).toEqual([]);
  });

  it('Day 5 is a drop-car rental: CAR-### or not set yet, 30 min default (DR R15)', () => {
    const parsed = dailyRewardWeeksSchema.parse(valid());
    for (const w of parsed.launch_weeks) {
      expect(w.day5).toEqual({ car_id: null, minutes: 30 });
    }
    expect(issues({ ...valid(), weeks: [entry('2027-W10')] })).toEqual([]);
    const bad = { ...valid(), weeks: [entry('2027-W10')] };
    bad.weeks[0].day5 = { car_id: 'TRL-020', minutes: 30 };
    expect(issues(bad)).toContain('expected CAR-###');
    bad.weeks[0].day5 = { car_id: 'CAR-031', minutes: 0 };
    expect(issues(bad)).toHaveLength(1);
    // One reward per day (DR R13): no cosmetic on Day 5.
    expect(
      issues({
        ...valid(),
        weeks: [
          {
            ...entry('2027-W10'),
            day5: {
              item_id: 'STK-006',
              name: { en: 'x', ar: null },
              asset_ref: null,
            },
          },
        ],
      }).length,
    ).toBeGreaterThan(0);
  });

  it('GDD 2026-10-24: DEC-021 / DEC-033 Day 7 exclusives are Epic', () => {
    const parsed = dailyRewardWeeksSchema.parse(valid());
    expect(parsed.launch_weeks[1].day7.name.en).toBe(
      'Al Buraq Decal (Animated, Epic)',
    );
    expect(parsed.launch_weeks[5].day7.name.en).toBe(
      'Falcon of the Night Decal (Animated, Epic)',
    );
  });

  it('items: PREFIX-### ids and a cosmetic asset_ref only', () => {
    const cfg = valid();
    cfg.launch_weeks[0].day3.item_id = 'trail-20';
    expect(issues(cfg)).toHaveLength(1);
    const ok = valid();
    ok.launch_weeks[0].day3.asset_ref = {
      asset_type: AssetType.DRIFT_TRAIL,
      asset_id: 20,
    };
    expect(issues(ok)).toEqual([]);
    ok.launch_weeks[0].day3.asset_ref = {
      asset_type: AssetType.CURRENCY,
      asset_id: 1,
    };
    expect(issues(ok)).toHaveLength(1);
  });
});
