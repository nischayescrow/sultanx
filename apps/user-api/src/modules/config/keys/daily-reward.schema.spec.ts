import {
  DAILY_REWARD_DEFAULTS,
  dailyRewardSchema,
  isMondayKey,
  upgradeStoredDailyReward,
} from './daily-reward.schema';

const valid = () => structuredClone(DAILY_REWARD_DEFAULTS);

describe('daily_reward config key', () => {
  it('the GDD defaults validate (fixed days, no loop fields)', () => {
    const parsed = dailyRewardSchema.parse(valid());
    expect(parsed.legacy_bumper).toBe(true);
    expect(parsed).not.toHaveProperty('rotation');
    expect(isMondayKey('2026-10-19')).toBe(true);
    expect(isMondayKey('2026-10-20')).toBe(false);
  });

  it('the 8-week loop fields are refused; old stored payloads are upgraded', () => {
    const old = { ...valid(), rotation_anchor: null, rotation: [] };
    expect(dailyRewardSchema.safeParse(old).success).toBe(false);
    expect(
      dailyRewardSchema.safeParse(upgradeStoredDailyReward(old)).success,
    ).toBe(true);
  });

  it('an LXP boost must be >1× and ≤10×; RC is a whole number', () => {
    const cfg = valid();
    cfg.days.day2.lxp_boost = { multiplier: 1, duration_s: 7200 };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
    const cfg2 = valid();
    cfg2.days.day1.rc = 50.5;
    expect(dailyRewardSchema.safeParse(cfg2).success).toBe(false);
  });

  it('GDD 2026-10-24 values: 150 / 2× 2 h / 200 / 2× 4 h = 350 RC a week', () => {
    const { days } = dailyRewardSchema.parse(valid());
    expect(days.day1).toEqual({ rc: 150, lxp_boost: null });
    expect(days.day2).toEqual({
      rc: 0,
      lxp_boost: { multiplier: 2, duration_s: 7200 },
    });
    expect(days.day4).toEqual({ rc: 200, lxp_boost: null });
    expect(days.day6).toEqual({
      rc: 0,
      lxp_boost: { multiplier: 2, duration_s: 14_400 },
    });
    expect(days.day1.rc + days.day4.rc).toBe(350);
  });

  it('one reward per day (DR R13): RC and a boost together, or neither, is refused', () => {
    const both = valid();
    both.days.day6.rc = 200;
    expect(dailyRewardSchema.safeParse(both).success).toBe(false);
    const none = valid();
    none.days.day1.rc = 0;
    expect(dailyRewardSchema.safeParse(none).success).toBe(false);
  });

  it('rotating days cannot be set as fixed days', () => {
    const cfg = {
      ...valid(),
      days: { ...valid().days, day3: { rc: 10, lxp_boost: null } },
    };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
  });
});
