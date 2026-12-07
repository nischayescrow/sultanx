import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
} from '../config/keys/battle-passes.schema';

type Migration = { upgrade(payload: unknown): unknown };
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261118100000-m23S1TestRewards.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

const SEED_S1 = BATTLE_PASSES_DEFAULTS.passes.find((x) => x.id === 'S1')!;

/** The stored S1 before this migration: another `test_rewards`, BP1's chapter names. */
function before(): Record<string, unknown> {
  const p = structuredClone(BATTLE_PASSES_DEFAULTS) as unknown as {
    passes: Record<string, unknown>[];
  };
  const bp1 = p.passes.find((x) => x.id === 'BP1')!;
  for (const pass of p.passes) delete pass.test_rewards;
  const s1 = p.passes.find((x) => x.id === 'S1')!;
  s1.chapters = structuredClone(bp1.chapters);
  // the stored flag differs from the seed (since BF30 the seed's S1 is the real Sandstorm Trial, false)
  s1.test_rewards = !SEED_S1.test_rewards;
  return p as unknown as Record<string, unknown>;
}

describe('migration m23S1TestRewards (Maulik 2026-11-18)', () => {
  it('turns the stored S1 into the seed: test rewards on, placeholder chapters', () => {
    const next = migration.upgrade(before());
    expect(battlePassesSchema.parse(next)).toEqual(BATTLE_PASSES_DEFAULTS);
  });

  it('keeps Live Ops edits on S1 (tiers, prices) and leaves BP1 / BP2 alone', () => {
    const cur = before() as { passes: Record<string, any>[] };
    cur.passes[0].prices.premium_rg = 999;
    const next = migration.upgrade(cur) as { passes: Record<string, any>[] };
    expect(next.passes[0]).toMatchObject({
      id: 'S1',
      test_rewards: SEED_S1.test_rewards,
      prices: { premium_rg: 999 },
    });
    expect(next.passes[1]).toEqual(cur.passes[1]);
    expect(next.passes[2]).toEqual(cur.passes[2]);
  });

  it('a second run changes nothing', () => {
    expect(migration.upgrade(BATTLE_PASSES_DEFAULTS)).toBeNull();
    expect(migration.upgrade({})).toBeNull();
  });
});
