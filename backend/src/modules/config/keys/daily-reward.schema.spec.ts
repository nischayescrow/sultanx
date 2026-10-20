import {
  DAILY_REWARD_DEFAULTS,
  dailyRewardSchema,
  isMondayKey,
} from './daily-reward.schema';
import { AssetType } from '@/modules/assetData/schemas/assetData.schema';

const valid = () => structuredClone(DAILY_REWARD_DEFAULTS);

describe('daily_reward config key', () => {
  it('the GDD defaults validate (8 rotation weeks, anchor unset)', () => {
    const parsed = dailyRewardSchema.parse(valid());
    expect(parsed.rotation).toHaveLength(8);
    expect(parsed.rotation_anchor).toBeNull();
    expect(parsed.legacy_bumper).toBe(true);
  });

  it('the anchor must be a Monday', () => {
    expect(isMondayKey('2026-10-19')).toBe(true);
    expect(isMondayKey('2026-10-20')).toBe(false);
    expect(
      dailyRewardSchema.safeParse({ ...valid(), rotation_anchor: '2026-10-20' })
        .success,
    ).toBe(false);
    expect(
      dailyRewardSchema.safeParse({ ...valid(), rotation_anchor: '2026-10-19' })
        .success,
    ).toBe(true);
  });

  it('weeks must run 1..n in order', () => {
    const cfg = valid();
    cfg.rotation[1].week = 3;
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
  });

  it('item ids must be PREFIX-###', () => {
    const cfg = valid();
    cfg.rotation[0].day3.item_id = 'trail-20';
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
  });

  it('asset_ref accepts a cosmetic type, not currency or XP', () => {
    const cfg = valid();
    cfg.rotation[0].day3.asset_ref = {
      asset_type: AssetType.DRIFT_TRAIL,
      asset_id: 20,
    };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(true);
    cfg.rotation[0].day3.asset_ref = {
      asset_type: AssetType.CURRENCY,
      asset_id: 1,
    };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
  });

  it('an LXP boost must be >1× and ≤10×; RC is a whole number', () => {
    const cfg = valid();
    cfg.days.day2.lxp_boost = { multiplier: 1, duration_s: 7200 };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
    const cfg2 = valid();
    cfg2.days.day1.rc = 50.5;
    expect(dailyRewardSchema.safeParse(cfg2).success).toBe(false);
  });

  it('rotating days cannot be set as fixed days', () => {
    const cfg = {
      ...valid(),
      days: { ...valid().days, day3: { rc: 10, lxp_boost: null } },
    };
    expect(dailyRewardSchema.safeParse(cfg).success).toBe(false);
  });
});
