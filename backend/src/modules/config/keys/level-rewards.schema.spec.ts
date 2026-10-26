import { CONFIG_REGISTRY } from './registry';
import { UserRole } from '@/modules/user/schemas/user.schema';
import {
  LEVEL_CONSUMABLE_CATEGORIES,
  LEVEL_GDD_ROWS,
  LEVEL_REWARDS_DEFAULTS,
  levelRewardsSchema,
  type LevelRewardsConfig,
} from './level-rewards.schema';

const row = (level: number) => LEVEL_REWARDS_DEFAULTS.levels[level - 1];
const withRow = (
  level: number,
  patch: Partial<LevelRewardsConfig['levels'][number]>,
): LevelRewardsConfig => {
  const next = structuredClone(LEVEL_REWARDS_DEFAULTS);
  Object.assign(next.levels[level - 1], patch);
  return next;
};
const issues = (payload: unknown) => {
  const parsed = levelRewardsSchema.safeParse(payload);
  return parsed.success ? [] : parsed.error.issues.map((i) => i.message);
};

describe('level_rewards (GDD Level Rewards › Levels; M08)', () => {
  it('seeds 50 levels, one reward each, in 5 themed sets of 10', () => {
    expect(levelRewardsSchema.parse(LEVEL_REWARDS_DEFAULTS)).toEqual(
      LEVEL_REWARDS_DEFAULTS,
    );
    expect(LEVEL_REWARDS_DEFAULTS.levels).toHaveLength(50);
    for (let set = 1; set <= 5; set++) {
      expect(
        LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.set === set),
      ).toHaveLength(10);
    }
  });

  it('set cars at L5 Common, L11 Rare, L21 Epic, L31 Legendary, L50 Royal (placeholder IDs)', () => {
    const cars = LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.category === 'car');
    expect(cars.map((r) => [r.level, r.rarity, r.item_id, r.placeholder])).toEqual([
      [5, 'common', 'CAR-TBD-L05', true],
      [11, 'rare', 'CAR-TBD-L11', true],
      [21, 'epic', 'CAR-TBD-L21', true],
      [31, 'legendary', 'CAR-TBD-L31', true],
      [50, 'royal', 'CAR-TBD-L50', true],
    ]);
  });

  it('Royal companion at L45; Royal only at L45 and L50 (R6)', () => {
    expect(row(45)).toMatchObject({ category: 'companion', rarity: 'royal', star: true });
    expect(
      LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.rarity === 'royal').map((r) => r.level),
    ).toEqual([45, 50]);
  });

  it('Rename Card RNC-001 at L12: consumable Utility item, a real ID (C42)', () => {
    expect(row(12)).toMatchObject({
      category: 'rename_card',
      rarity: 'utility',
      item_id: 'RNC-001',
      placeholder: false,
    });
    expect(LEVEL_CONSUMABLE_CATEGORIES.has('rename_card')).toBe(true);
    // Every other level waits for Open Item #1 (item IDs): marked placeholders.
    const others = LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.level !== 12);
    expect(others.every((r) => r.placeholder && /-TBD-L\d{2}$/.test(r.item_id))).toBe(true);
  });

  it('★ flags and anchors follow the GDD Levels sheet', () => {
    expect(LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.star).map((r) => r.level)).toEqual([
      5, 10, 15, 20, 25, 30, 35, 40, 45, 50,
    ]);
    expect(LEVEL_REWARDS_DEFAULTS.levels.filter((r) => r.anchor).map((r) => r.level)).toEqual([
      1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50,
    ]);
    expect(row(50).milestone).toBe('Grand finale — Set 5 Royal car');
    expect(row(11).milestone).toBe('Set 2 car');
  });

  it('the same category never repeats within 6 levels (R13)', () => {
    const last = new Map<string, number>();
    for (const r of LEVEL_GDD_ROWS) {
      const prev = last.get(r.category);
      if (prev !== undefined) expect(r.level - prev).toBeGreaterThanOrEqual(6);
      last.set(r.category, r.level);
    }
  });

  it('accepts a real item ID with the category prefix', () => {
    expect(issues(withRow(13, { item_id: 'NFR-021', placeholder: false }))).toEqual([]);
  });

  it('refuses edits to GDD columns (category, rarity, milestone, set)', () => {
    expect(issues(withRow(5, { rarity: 'rare' }))[0]).toMatch(/L5 rarity is a GDD value/);
    expect(issues(withRow(13, { category: 'photo' }))[0]).toMatch(/GDD value/);
    expect(issues(withRow(10, { star: false }))[0]).toMatch(/L10 star/);
  });

  it('refuses a wrong prefix, a duplicate ID and a bad placeholder', () => {
    expect(issues(withRow(13, { item_id: 'TTL-001', placeholder: false }))[0]).toMatch(
      /L13 item must be NFR-###/,
    );
    const dup = withRow(13, { item_id: 'NFR-021', placeholder: false });
    Object.assign(dup.levels[21], { item_id: 'NFR-021', placeholder: false });
    expect(issues(dup)[0]).toMatch(/NFR-021 is already the L13 reward/);
    expect(issues(withRow(5, { item_id: 'CAR-001-TBD' }))[0]).toMatch(
      /L5 placeholder must be CAR-TBD-L05/,
    );
  });

  it('is never currency: no category maps to RC/RG/XP', () => {
    const categories = new Set(LEVEL_GDD_ROWS.map((r) => r.category));
    expect([...categories].some((c) => /currency|rc|rg|xp/i.test(c))).toBe(false);
  });

  it('is a registry key edited by Design (+ Admin), no LEAD approval', () => {
    expect(CONFIG_REGISTRY.level_rewards.editors).toEqual([UserRole.DESIGN]);
    expect('approval' in CONFIG_REGISTRY.level_rewards).toBe(false);
  });
});
