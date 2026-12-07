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

  it('Royal Drift Trail at L45; Royal only at L45 and L50 (R6)', () => {
    expect(row(45)).toMatchObject({
      category: 'drift_trail',
      rarity: 'royal',
      star: true,
      milestone: 'Royal Drift Trail (level-exclusive)',
      item_id: 'TRL-TBD-L45',
    });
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

  it('GDD 2026-11-16: no stamps, emotes or companions; L1/23/30/39/40/46 Decals, L9 Sticker, L45 Trail', () => {
    const cats = new Set<string>(LEVEL_GDD_ROWS.map((r) => r.category));
    for (const gone of ['post_match_stamp', 'character_emote', 'companion']) {
      expect(cats.has(gone)).toBe(false);
    }
    for (const level of [1, 23, 30, 39, 40, 46]) {
      expect(row(level)).toMatchObject({
        category: 'decals',
        item_id: `DEC-TBD-L${String(level).padStart(2, '0')}`,
      });
    }
    expect(row(9)).toMatchObject({ category: 'sticker_animated', rarity: 'uncommon', item_id: 'STK-TBD-L09' });
    expect(LEVEL_GDD_ROWS.some((r) => /^(STP|EMO|CMP)-/.test(r.item_id))).toBe(false);
    expect(issues(withRow(13, { category: 'companion' as never }))).not.toEqual([]);
  });

  it('the same category never repeats within 6 levels (R13), except the GDD 11-13 Decal rows (Ashish question)', () => {
    // The 2026-11-13 Levels sheet turned stamps/emotes into Decals at L1, 23,
    // 30, 39, 40, 46, so Decals now sit 1–2 levels apart (L1/3, L23/24,
    // L39/40, L46/48). The Levels sheet is built as written; R13 is asked.
    const last = new Map<string, number>();
    const decalGaps: number[][] = [];
    for (const r of LEVEL_GDD_ROWS) {
      const prev = last.get(r.category);
      if (prev !== undefined && r.level - prev < 6) {
        expect(r.category).toBe('decals');
        decalGaps.push([prev, r.level]);
      }
      last.set(r.category, r.level);
    }
    expect(decalGaps).toEqual([
      [1, 3],
      [23, 24],
      [39, 40],
      [46, 48],
    ]);
  });

  it('upgrades a stored pre-11-16 payload: removed-category rows take the GDD row + placeholder, others kept', () => {
    const old = structuredClone(LEVEL_REWARDS_DEFAULTS) as { levels: Record<string, unknown>[] };
    Object.assign(old.levels[0], { category: 'post_match_stamp', item_id: 'STP-TBD-L01' });
    Object.assign(old.levels[8], { category: 'character_emote', item_id: 'EMO-004', placeholder: false });
    Object.assign(old.levels[44], { category: 'companion', milestone: 'Royal companion', item_id: 'CMP-TBD-L45' });
    Object.assign(old.levels[12], { item_id: 'NFR-021', placeholder: false });
    const up = CONFIG_REGISTRY.level_rewards.upgradeStored!(old) as LevelRewardsConfig;
    expect(issues(up)).toEqual([]);
    expect(up.levels[0]).toEqual(row(1));
    expect(up.levels[8]).toEqual(row(9));
    expect(up.levels[44]).toEqual(row(45));
    expect(up.levels[12]).toMatchObject({ item_id: 'NFR-021', placeholder: false });
    // Current payloads pass through untouched.
    expect(CONFIG_REGISTRY.level_rewards.upgradeStored!(LEVEL_REWARDS_DEFAULTS)).toBe(
      LEVEL_REWARDS_DEFAULTS,
    );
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
