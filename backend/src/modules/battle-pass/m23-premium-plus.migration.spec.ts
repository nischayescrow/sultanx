import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
} from '../config/keys/battle-passes.schema';

type Migration = { upgrade(payload: unknown): unknown };
/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../../../migrations/20261119100000-m23PremiumPlus.js') as Migration;
/* eslint-enable @typescript-eslint/no-require-imports */

type Payload = { passes: { id: string; prices: Record<string, unknown> }[] };

/** The stored config before this migration: no `premium_plus` on any pass. */
function before(): Payload {
  const p = structuredClone(BATTLE_PASSES_DEFAULTS) as unknown as Payload;
  for (const pass of p.passes) delete pass.prices.premium_plus;
  return p;
}

describe('migration m23PremiumPlus (Ashish 2026-11-19, Rules #5a/#23)', () => {
  // The migration reads the live seed: since BF30 that is 1,250 RG / 5 tiers.
  const PLUS = BATTLE_PASSES_DEFAULTS.passes[0].prices.premium_plus;

  it('adds Premium Plus from the seed to every pass: the stored config becomes the seed', () => {
    expect(PLUS).toEqual({ rg: 1250, tiers: 5 });
    const next = migration.upgrade(before()) as Payload;
    for (const p of next.passes) {
      expect(p.prices.premium_plus).toEqual(PLUS);
    }
    expect(battlePassesSchema.parse(next)).toEqual(BATTLE_PASSES_DEFAULTS);
  });

  it('keeps Live Ops edits: other prices stay, a pass that has Plus keeps its own', () => {
    const cur = before();
    cur.passes[0].prices.premium_rg = 999;
    cur.passes[1].prices.premium_plus = { rg: 1300, tiers: 4 };
    const next = migration.upgrade(cur) as Payload;
    expect(next.passes[0].prices).toMatchObject({
      premium_rg: 999,
      premium_plus: PLUS,
    });
    expect(next.passes[1].prices.premium_plus).toEqual({ rg: 1300, tiers: 4 });
  });

  it('a second run changes nothing', () => {
    expect(migration.upgrade(BATTLE_PASSES_DEFAULTS)).toBeNull();
    expect(migration.upgrade({})).toBeNull();
  });
});
