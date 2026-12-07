import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
} from '../config/keys/battle-passes.schema';

type Migration = { upgrade(payload: unknown): unknown };
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261127120000-bf30BattlePass30Tiers.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

type Pass = Record<string, any>;
type Payload = { tier_bpxp: number; grace_days: number; passes: Pass[] };

/** The stored config before BF30: 50 tiers × 100 BPXP, a 10-tier pack, Plus 1,450 / 10, S1 a test pass. */
function before(): Payload {
  const p = structuredClone(BATTLE_PASSES_DEFAULTS) as unknown as Payload;
  p.tier_bpxp = 100;
  for (const pass of p.passes) {
    pass.tiers = Array.from({ length: 50 }, (_, i) => ({
      tier: i + 1,
      free: i % 3 ? null : 'DEC-011',
      premium: 'CAR-030',
    }));
    pass.chapters = pass.chapters.map((c: Pass, i: number) => ({
      ...c,
      from: i * 10 + 1,
      to: i * 10 + 10,
    }));
    delete pass.placeholders;
    pass.prices.catch_up = {
      one_rg: 60,
      five_rg: 275,
      ten_rg: 500,
      per_tier_rg: 50,
      cap_rg: 2500,
    };
    pass.prices.premium_plus = { rg: 1450, tiers: 10 };
  }
  const s1 = p.passes.find((x) => x.id === 'S1')!;
  Object.assign(s1, {
    test_rewards: true,
    name: { en: '[PASS NAME]', ar: null },
    theme: 'test_pass',
  });
  return p;
}

describe('migration bf30BattlePass30Tiers (GDD 2026-11-27; Maulik §80)', () => {
  it('re-lays every pass to 30 tiers × 170: the stored config becomes the seed', () => {
    const next = migration.upgrade(before()) as Payload;
    expect(next.tier_bpxp).toBe(170);
    for (const p of next.passes) {
      expect(p.tiers).toHaveLength(30);
      expect(p.prices.catch_up).toEqual({
        one_rg: 60,
        five_rg: 275,
        per_tier_rg: 50,
        cap_rg: 1500,
      });
      expect(p.prices.premium_plus).toEqual({ rg: 1250, tiers: 5 });
    }
    // the old S1 test pass is now Sandstorm Trial with real rewards
    expect(next.passes[0]).toMatchObject({
      id: 'S1',
      test_rewards: false,
      name: { en: 'Sandstorm Trial' },
      theme: 'sandstorm_trial',
    });
    expect(battlePassesSchema.parse(next)).toEqual(BATTLE_PASSES_DEFAULTS);
  });

  it('keeps Live Ops edits outside the layout (Premium price, name, month)', () => {
    const cur = before();
    cur.passes[1].prices.premium_rg = 999;
    cur.passes[2].name = { en: 'Night Falcon II', ar: null };
    const next = migration.upgrade(cur) as Payload;
    expect(next.passes[1].prices.premium_rg).toBe(999);
    expect(next.passes[2].name).toEqual({ en: 'Night Falcon II', ar: null });
    expect(next.passes[2].month).toBe(cur.passes[2].month);
    // the input is not changed
    expect(cur.passes[1].tiers).toHaveLength(50);
  });

  it('stops on a pass the seed has no 30-tier layout for', () => {
    const cur = before();
    cur.passes.push({ ...structuredClone(cur.passes[2]), id: 'BP9' });
    expect(() => migration.upgrade(cur)).toThrow(/BP9/);
  });

  it('a second run changes nothing', () => {
    const once = migration.upgrade(before());
    expect(migration.upgrade(once)).toBeNull();
    expect(migration.upgrade(BATTLE_PASSES_DEFAULTS)).toBeNull();
    expect(migration.upgrade({})).toBeNull();
    expect(migration.upgrade(null)).toBeNull();
  });
});
