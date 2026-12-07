import { DAILY_REWARD_DEFAULTS } from '@/modules/config/keys/daily-reward.schema';
import {
  DAILY_REWARD_WEEKS_DEFAULTS,
  type DailyRewardWeeksConfig,
} from '@/modules/config/keys/daily-reward-weeks.schema';
import { riyadhDayKey, riyadhWeekKey } from '@/modules/clock/clock.util';
import {
  addDays,
  calendarDayOf,
  dayStateOf,
  hasReward,
  rewardFor,
  startedWeekChanges,
  dropCarOfWeek,
  weekPlanFor,
} from './daily-calendar';

const config = structuredClone(DAILY_REWARD_DEFAULTS);
const LAUNCH = '2026-10-19';
const weeksCfg = (over: Partial<DailyRewardWeeksConfig> = {}) => ({
  ...structuredClone(DAILY_REWARD_WEEKS_DEFAULTS),
  ...over,
});
const liveWeek = (iso_week: string, d7 = 'TRL-900') => ({
  iso_week,
  day3: { item_id: 'TRL-901', name: { en: 'A', ar: null }, asset_ref: null },
  day5: { car_id: 'CAR-031', minutes: 45 },
  day7: { item_id: d7, name: { en: 'C', ar: null }, asset_ref: null },
});

describe('daily calendar (Daily_Reward GDD)', () => {
  describe('weekday on the Asia/Riyadh clock (DR KP1, H-#2)', () => {
    it('Monday = 1 … Sunday = 7', () => {
      // Mon 2026-10-19 … Sun 2026-10-25, noon Riyadh (09:00Z).
      for (let i = 0; i < 7; i++) {
        const at = new Date(Date.UTC(2026, 9, 19 + i, 9));
        expect(calendarDayOf(riyadhDayKey(at), riyadhWeekKey(at))).toBe(i + 1);
      }
    });

    it('Sunday 22:30Z is already Monday in Riyadh', () => {
      const at = new Date('2026-10-25T22:30:00Z'); // Mon 01:30 Riyadh
      expect(riyadhDayKey(at)).toBe('2026-10-26');
      expect(calendarDayOf(riyadhDayKey(at), riyadhWeekKey(at))).toBe(1);
    });

    it('rejects a day outside the week', () => {
      expect(() => calendarDayOf('2026-10-26', '2026-10-19')).toThrow();
    });
  });

  describe('fixed days (DR R3, Weekly Calendar)', () => {
    it('D1 150 RC, D2 2× LXP 2 h, D4 200 RC, D6 2× LXP 4 h (GDD 2026-10-24)', () => {
      expect(rewardFor(config, 1, null)).toMatchObject({
        rc: 150,
        lxp_boost: null,
      });
      expect(rewardFor(config, 2, null)).toMatchObject({
        rc: 0,
        lxp_boost: { multiplier: 2, duration_s: 7200 },
      });
      expect(rewardFor(config, 4, null)).toMatchObject({
        rc: 200,
        lxp_boost: null,
      });
      // One reward per day (DR R13): Saturday is the boost only, no RC.
      expect(rewardFor(config, 6, null)).toMatchObject({
        rc: 0,
        lxp_boost: { multiplier: 2, duration_s: 14_400 },
      });
    });

    it('350 RC per week (DR KP2)', () => {
      const total = ([1, 2, 3, 4, 5, 6, 7] as const)
        .map(
          (d) =>
            rewardFor(
              config,
              d,
              weekPlanFor(weeksCfg({ launch_start: LAUNCH }), LAUNCH).items,
            ).rc,
        )
        .reduce((a, b) => a + b, 0);
      expect(total).toBe(350);
    });
  });

  describe('independent weeks (DR R4, R12, Weekly Items; MF4)', () => {
    const launched = weeksCfg({ launch_start: LAUNCH });
    const items = (weekKey: string, cfg = launched) =>
      weekPlanFor(cfg, weekKey).items;

    it('Launch week 1: TRL-020 / drop-car rental / TRL-021 (exclusive)', () => {
      const plan = weekPlanFor(launched, LAUNCH);
      expect(plan).toMatchObject({
        source: 'launch',
        launch_week: 1,
        iso_week: '2026-W43',
      });
      expect(rewardFor(config, 3, plan.items).item?.item_id).toBe('TRL-020');
      // Day 5 is the drop-car rental; no car set yet → no Day 5 reward.
      const d5 = rewardFor(config, 5, plan.items);
      expect(d5).toMatchObject({ item: null, rental: null, rotating: true });
      expect(plan.items?.day5).toEqual({ car_id: null, minutes: 30 });
      const d7 = rewardFor(config, 7, plan.items);
      expect(d7.item?.item_id).toBe('TRL-021');
      expect(d7.exclusive).toBe(true);
    });

    it('Launch week 8: DEC-034 City Lights Decal (Rare) / rental / PDC-019', () => {
      const week8 = addDays(LAUNCH, 49);
      expect(weekPlanFor(launched, week8).launch_week).toBe(8);
      expect(items(week8)?.day3).toMatchObject({
        item_id: 'DEC-034',
        name: { en: 'City Lights Decal (Rare)' },
      });
      expect(items(week8)?.day5.car_id).toBeNull();
      expect(items(week8)?.day7.item_id).toBe('PDC-019');
    });

    it('Launch weeks are used once: week 9 is not week 1 again (no loop)', () => {
      // Day 57 after launch: the old loop gave week 1 here.
      const week9 = addDays(LAUNCH, 56);
      const plan = weekPlanFor(launched, week9);
      expect(plan.source).toBe('none');
      expect(plan.items).toBeNull();
      for (const day of [3, 5, 7] as const) {
        expect(hasReward(rewardFor(config, day, plan.items))).toBe(false);
      }
      // Fixed days still pay.
      expect(rewardFor(config, 1, plan.items).rc).toBe(150);
    });

    it('after the Launch weeks each ISO week takes its own live-ops entry', () => {
      const cfg = weeksCfg({
        launch_start: LAUNCH,
        weeks: [liveWeek('2026-W52')],
      });
      const plan = weekPlanFor(cfg, '2026-12-21');
      expect(plan).toMatchObject({
        source: 'live_ops',
        iso_week: '2026-W52',
        launch_week: null,
      });
      expect(plan.items?.day7.item_id).toBe('TRL-900');
      // Day 5: the week's drop car for the configured minutes (DR R15).
      expect(rewardFor(config, 5, plan.items)).toMatchObject({
        item: null,
        rental: { car_id: 'CAR-031', minutes: 45 },
      });
      expect(hasReward(rewardFor(config, 5, plan.items))).toBe(true);
      // The week after has no entry: fixed days only, no fallback.
      expect(weekPlanFor(cfg, '2026-12-28').source).toBe('none');
    });

    it('before launch_start, or with no launch_start, there are no Launch weeks', () => {
      expect(weekPlanFor(launched, '2026-10-12').source).toBe('none');
      expect(weekPlanFor(weeksCfg(), LAUNCH).source).toBe('none');
    });

    it('without items Days 3/5/7 are empty', () => {
      for (const day of [3, 5, 7] as const) {
        const reward = rewardFor(config, day, null);
        expect(reward.item).toBeNull();
        expect(hasReward(reward)).toBe(false);
      }
    });
  });

  describe('a started week never changes (DR R4: set before Monday 00:00)', () => {
    const now = '2026-11-02'; // current week (W45)

    it('a future week can be added, changed and removed', () => {
      const current = weeksCfg({ weeks: [liveWeek('2026-W46')] });
      const next = weeksCfg({
        weeks: [liveWeek('2026-W46', 'TRL-950'), liveWeek('2026-W47')],
      });
      expect(startedWeekChanges(next, current, now)).toEqual([]);
      expect(startedWeekChanges(weeksCfg(), current, now)).toEqual([]);
    });

    it('the current or a past week cannot be added, changed or removed', () => {
      const current = weeksCfg({ weeks: [liveWeek('2026-W44')] });
      expect(startedWeekChanges(weeksCfg(), current, now)).toEqual([
        'weeks.2026-W44: the week has started',
      ]);
      const added = weeksCfg({
        weeks: [liveWeek('2026-W44'), liveWeek('2026-W45', 'TRL-951')],
      });
      expect(startedWeekChanges(added, current, now)).toEqual([
        'weeks.2026-W45: the week has started',
      ]);
    });

    it('launch_start must be after the current week; once started it is frozen', () => {
      expect(
        startedWeekChanges(
          weeksCfg({ launch_start: '2026-11-02' }),
          weeksCfg(),
          now,
        ),
      ).toEqual(['launch_start: must be a Monday after the current week']);
      expect(
        startedWeekChanges(
          weeksCfg({ launch_start: '2026-11-09' }),
          weeksCfg(),
          now,
        ),
      ).toEqual([]);

      const live = weeksCfg({ launch_start: '2026-10-26' }); // week 2 now
      expect(startedWeekChanges(weeksCfg(), live, now)).toContain(
        'launch_start: the Launch weeks have started',
      );
      const editWeek2 = weeksCfg({ launch_start: '2026-10-26' });
      editWeek2.launch_weeks[1].day5.item_id = 'HRN-099';
      expect(startedWeekChanges(editWeek2, live, now)).toEqual([
        'launch_weeks.1: Launch week 2 has started',
      ]);
      const editWeek3 = weeksCfg({ launch_start: '2026-10-26' });
      editWeek3.launch_weeks[2].day5.item_id = 'PDC-099';
      expect(startedWeekChanges(editWeek3, live, now)).toEqual([]);
    });
  });

  describe('LOB-03 day states', () => {
    const today = '2026-10-21';
    const state = (dayKey: string, claimed = false, reward = true) =>
      dayStateOf({ dayKey, todayKey: today, claimed, hasReward: reward });

    it('past unclaimed → MISSED (lost, DR R1); claimed → CLAIMED', () => {
      expect(state('2026-10-19')).toBe('MISSED');
      expect(state('2026-10-19', true)).toBe('CLAIMED');
    });

    it('today → AVAILABLE; tomorrow → TOMORROW; later → LOCKED', () => {
      expect(state(today)).toBe('AVAILABLE');
      expect(state(addDays(today, 1))).toBe('TOMORROW');
      expect(state(addDays(today, 2))).toBe('LOCKED');
    });

    it('a day with no reward is LOCKED, today included', () => {
      expect(state(today, false, false)).toBe('LOCKED');
      expect(state('2026-10-19', false, false)).toBe('LOCKED');
    });
  });
});

describe("BF34a NEW-3 · dropCarOfWeek (DR R15: Day 5 = the week's drop car)", () => {
  const drops = [
    { at: '2027-01-01T08:00:00Z', cars: ['CAR-001', 'CAR-002'] }, // launch drop, Fri 1 Jan
    { at: '2027-01-07T16:00:00Z', cars: ['CAR-010'] }, // Thu 7 Jan 20:00 GST
    { at: '2027-01-14T16:00:00Z', cars: ['CAR-020'] },
  ];

  it('takes the debut (first) car of the drop that opens in the Mon–Sun Riyadh week', () => {
    expect(dropCarOfWeek(drops, '2026-12-28')).toBe('CAR-001');
    expect(dropCarOfWeek(drops, '2027-01-04')).toBe('CAR-010');
    expect(dropCarOfWeek(drops, '2027-01-11')).toBe('CAR-020');
  });

  it('null when no drop opens that week', () => {
    expect(dropCarOfWeek(drops, '2027-01-18')).toBeNull();
    expect(dropCarOfWeek([], '2027-01-04')).toBeNull();
  });

  it('the Riyadh week boundary: Sunday 21:00 UTC is Monday 00:00 Riyadh', () => {
    const edge = [{ at: '2027-01-10T21:00:00Z', cars: ['CAR-030'] }];
    expect(dropCarOfWeek(edge, '2027-01-04')).toBeNull();
    expect(dropCarOfWeek(edge, '2027-01-11')).toBe('CAR-030');
  });

  it('two drops in one week: the earliest wins', () => {
    const two = [
      { at: '2027-01-08T10:00:00Z', cars: ['CAR-050'] },
      { at: '2027-01-07T16:00:00Z', cars: ['CAR-040'] },
    ];
    expect(dropCarOfWeek(two, '2027-01-04')).toBe('CAR-040');
  });

  it('weekPlanFor with drops: the drop car replaces a stored car; minutes stay', () => {
    const weeks = {
      launch_start: '2027-01-04',
      launch_weeks: [
        {
          week: 1,
          day3: {
            item_id: 'TRL-020',
            name: { en: 'A', ar: null },
            asset_ref: null,
          },
          day5: { car_id: 'CAR-099', minutes: 45 },
          day7: {
            item_id: 'TRL-021',
            name: { en: 'B', ar: null },
            asset_ref: null,
          },
        },
      ],
      weeks: [],
    };
    const plan = weekPlanFor(weeks, '2027-01-04', drops);
    expect(plan.day5).toEqual({ car_id: 'CAR-010', minutes: 45 });
    expect(plan.items?.day5).toEqual({ car_id: 'CAR-010', minutes: 45 });
    const none = weekPlanFor(weeks, '2026-12-28', drops);
    expect(none.items).toBeNull();
    expect(none.day5).toEqual({ car_id: 'CAR-001', minutes: 30 });
    // Without the drop calendar (old callers): the stored car.
    expect(weekPlanFor(weeks, '2027-01-04').day5.car_id).toBe('CAR-099');
  });
});
