import { DAILY_REWARD_DEFAULTS } from '@/modules/config/keys/daily-reward.schema';
import { riyadhDayKey, riyadhWeekKey } from '@/modules/clock/clock.util';
import {
  addDays,
  calendarDayOf,
  dayStateOf,
  hasReward,
  rewardFor,
  rotationWeekFor,
  weekKeyOfRotation,
} from './daily-calendar';

const config = structuredClone(DAILY_REWARD_DEFAULTS);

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
    it('D1 50 RC, D2 1.5× LXP 2 h, D4 100 RC, D6 200 RC + 2× LXP 4 h', () => {
      expect(rewardFor(config, 1, null)).toMatchObject({
        rc: 50,
        lxp_boost: null,
      });
      expect(rewardFor(config, 2, null)).toMatchObject({
        rc: 0,
        lxp_boost: { multiplier: 1.5, duration_s: 7200 },
      });
      expect(rewardFor(config, 4, null)).toMatchObject({ rc: 100 });
      expect(rewardFor(config, 6, null)).toMatchObject({
        rc: 200,
        lxp_boost: { multiplier: 2, duration_s: 14_400 },
      });
    });

    it('350 RC per week (DR KP2)', () => {
      const total = ([1, 2, 3, 4, 5, 6, 7] as const)
        .map((d) => rewardFor(config, d, 1).rc)
        .reduce((a, b) => a + b, 0);
      expect(total).toBe(350);
    });
  });

  describe('rotation (DR R4–R5, Rotation sheet)', () => {
    it('rotation week = whole weeks since the anchor Monday + 1', () => {
      expect(rotationWeekFor('2026-10-19', '2026-10-19', 8)).toBe(1);
      expect(rotationWeekFor('2026-10-26', '2026-10-19', 8)).toBe(2);
      expect(rotationWeekFor('2026-12-07', '2026-10-19', 8)).toBe(8);
    });

    it('week 8 is followed by week 1 (free-running loop, DR R12)', () => {
      expect(rotationWeekFor('2026-12-14', '2026-10-19', 8)).toBe(1);
      expect(rotationWeekFor('2026-12-21', '2026-10-19', 8)).toBe(2);
      expect(rotationWeekFor('2027-02-01', '2026-10-19', 8)).toBe(8);
      expect(rotationWeekFor('2027-02-08', '2026-10-19', 8)).toBe(1);
      // Day 57 after the anchor (Mon of the 9th week) is week 1.
      expect(rotationWeekFor(addDays('2026-10-19', 56), '2026-10-19', 8)).toBe(
        1,
      );
    });

    it('no anchor, before the anchor or no rotation data → no rotation week', () => {
      expect(rotationWeekFor('2026-10-19', null, 8)).toBeNull();
      expect(rotationWeekFor('2026-10-12', '2026-10-19', 8)).toBeNull();
      expect(rotationWeekFor('2026-10-19', '2026-10-19', 0)).toBeNull();
    });

    it('a selected week maps to its Monday in the current loop', () => {
      const anchor = '2026-10-19';
      expect(weekKeyOfRotation(anchor, 8, '2026-10-19', 8)).toBe('2026-12-07');
      // Current = week 2 of the second loop (2026-12-21).
      expect(weekKeyOfRotation(anchor, 1, '2026-12-21', 8)).toBe('2026-12-14');
      expect(weekKeyOfRotation(anchor, 8, '2026-12-21', 8)).toBe('2027-02-01');
      // Before the anchor: the first loop.
      expect(weekKeyOfRotation(anchor, 2, '2026-10-05', 8)).toBe('2026-10-26');
    });

    it('week 1: TRL-020 / STK-006 / TRL-021 (exclusive)', () => {
      expect(rewardFor(config, 3, 1).item?.item_id).toBe('TRL-020');
      expect(rewardFor(config, 5, 1).item?.item_id).toBe('STK-006');
      const d7 = rewardFor(config, 7, 1);
      expect(d7.item?.item_id).toBe('TRL-021');
      expect(d7.exclusive).toBe(true);
    });

    it('week 8: DEC-034 / TRL-039 / PDC-019', () => {
      expect(rewardFor(config, 3, 8).item?.item_id).toBe('DEC-034');
      expect(rewardFor(config, 5, 8).item?.item_id).toBe('TRL-039');
      expect(rewardFor(config, 7, 8).item?.item_id).toBe('PDC-019');
    });

    it('without a rotation week Days 3/5/7 are empty', () => {
      for (const day of [3, 5, 7] as const) {
        const reward = rewardFor(config, day, null);
        expect(reward.item).toBeNull();
        expect(hasReward(reward)).toBe(false);
      }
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
