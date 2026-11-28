import {
  BATTLE_PASSES_DEFAULTS,
  battlePassesSchema,
  passContentIssues,
  placeholderCode,
} from '../config/keys/battle-passes.schema';
import finalIds from './data/bf30-s1-final-ids.json';
import { BF30_GRANT_REWRITE } from './battle-pass.service';
import { withS1Placeholders } from './testing/s1-placeholders';

type Pass = Record<string, any>;
type Payload = { passes: Pass[] } & Record<string, unknown>;
type Row = Record<string, any>;
type Db = { collection(name: string): unknown };

type ConfigMigration = {
  FINAL_IDS: Record<string, string>;
  missingFinalIds(hasItem?: (code: string) => boolean): string[];
  upgrade(payload: unknown, hasItem?: (code: string) => boolean): unknown;
};
type GrantMigration = {
  TAG: string;
  FINAL_IDS: Record<string, string>;
  plan(
    db: Db,
    opts?: { hasItem?: (code: string) => boolean; userIds?: unknown[] },
  ): Promise<{
    toRewrite: number;
    players: number;
    byCode: Record<string, number>;
    rewritten: number;
    rewrittenByStatus: Record<string, number>;
    missingFinalIds: string[];
  }>;
  rewrite(
    db: Db,
    opts?: { hasItem?: (code: string) => boolean; userIds?: unknown[] },
  ): Promise<number>;
  up(db: Db): Promise<void>;
  down(db: Db): Promise<void>;
};
/* eslint-disable @typescript-eslint/no-require-imports */
const config =
  require('../../../migrations/20261128120000-bf30S1FinalIds.js') as ConfigMigration;
const grants =
  require('../../../migrations/20261128120100-bf30S1GrantRewrite.js') as GrantMigration;
/* eslint-enable @typescript-eslint/no-require-imports */

const FINAL = finalIds as Record<string, string>;
const FINALS = new Set(Object.values(FINAL));
const all = () => true;

/** S1 Test Pass Tiers (gdd_txt, final ids 2026-11-28): tier → [free, premium]. */
const S1_TABLE: Record<number, [string | null, string]> = {
  1: [null, 'CAR-034'],
  2: [null, 'EXH-023'],
  3: ['CAR-035', 'DEC-057'],
  4: [null, 'UGL-027'],
  5: ['NFR-024', 'PFR-027'],
  6: ['DEC-058', 'TTL-051'],
  7: [null, 'PHO-023'],
  8: ['PFR-028', 'DEC-059'],
  9: ['EXH-024', 'HRN-013'],
  10: ['PDC-024', 'NFR-025'],
  11: [null, 'PDC-025'],
  12: ['PHO-024', 'EXH-025'],
  13: ['STK-015', 'TRL-040'],
  14: [null, 'RIM-012'],
  15: ['DEC-060', 'STK-016'],
  16: ['RNC-001', 'DEC-061'],
  17: ['NFR-026', 'UGL-028'],
  18: ['UGL-029', 'HRN-014'],
  19: [null, 'NFR-027'],
  20: ['CHR-012', 'PHO-025'],
  21: ['TRL-041', 'DEC-062'],
  22: [null, 'PFR-029'],
  23: ['DEC-063', 'RIM-013'],
  24: ['PHO-026', 'ENG-006'],
  25: [null, 'STK-017'],
  26: ['EXH-026', 'PDC-026'],
  27: ['STK-018', 'DEC-064'],
  28: [null, 'UGL-030'],
  29: ['DEC-065', 'CHR-013'],
  30: ['UGL-031', 'TRL-042'],
};

/** A stored config from before the migration: S1 on its placeholder ids. */
const stored = () =>
  withS1Placeholders(BATTLE_PASSES_DEFAULTS) as unknown as Payload;
const storedS1 = () => stored().passes.find((p) => p.id === 'S1')!;

describe('BF30 S1 final ids (S1 Test Pass Tiers; Maulik §81.2 / §91)', () => {
  it('maps every S1 placeholder once, to a new id of its own category', () => {
    const s1 = storedS1();
    const placeholders = Object.keys(s1.placeholders);
    expect(placeholders).toHaveLength(49);
    expect(Object.keys(FINAL).sort()).toEqual([...placeholders].sort());
    expect(FINALS.size).toBe(49);
    for (const [ph, id] of Object.entries(FINAL)) {
      expect(id).toMatch(/^[A-Z]{3}-\d{3}$/);
      expect(id.slice(0, 3)).toBe(s1.placeholders[ph].category);
    }
    // a final id is never one of BP1 / BP2's items
    const others = BATTLE_PASSES_DEFAULTS.passes
      .filter((p) => p.id !== 'S1')
      .flatMap((p) => p.tiers.flatMap((t) => [t.free, t.premium]));
    expect(others.filter((c) => c && FINALS.has(c))).toEqual([]);
  });

  it('gives each slot its id from the S1 table; Rename Card stays RNC-001 on free T16', () => {
    const next = config.upgrade(stored(), all) as Payload;
    const s1 = next.passes.find((p) => p.id === 'S1')!;
    expect(s1.tiers).toHaveLength(30);
    for (const t of s1.tiers as {
      tier: number;
      free: string | null;
      premium: string;
    }[]) {
      expect([t.free, t.premium]).toEqual(S1_TABLE[t.tier]);
    }
    expect(FINAL[placeholderCode('S1', 1, 'premium')]).toBe('CAR-034');
    expect(FINAL[placeholderCode('S1', 3, 'free')]).toBe('CAR-035');
    expect(Object.values(FINAL)).not.toContain('RNC-001');
  });

  it('the seed is the migrated config (S1 on final ids); every final id has its catalog row (build_catalog.py)', () => {
    const next = config.upgrade(stored()) as Payload;
    expect(battlePassesSchema.parse(next)).toEqual(BATTLE_PASSES_DEFAULTS);
    expect(config.missingFinalIds()).toEqual([]);
    expect(config.upgrade(structuredClone(BATTLE_PASSES_DEFAULTS))).toBeNull();
  });

  describe('config migration bf30S1FinalIds', () => {
    it('S1 on final ids, placeholders emptied, still a valid pass; BP1 / BP2 and the rest untouched', () => {
      const cur = stored();
      cur.passes[0].prices.premium_rg = 999;
      const next = config.upgrade(cur, all) as Payload;
      const s1 = next.passes.find((p) => p.id === 'S1')!;
      expect(s1.placeholders).toEqual({});
      expect(s1.prices.premium_rg).toBe(999);
      expect(s1.name).toEqual(cur.passes[0].name);
      expect(next.passes.slice(1)).toEqual(cur.passes.slice(1));
      const parsed = battlePassesSchema.parse(next);
      expect(passContentIssues(parsed.passes[0])).toEqual([]);
      // the input is not changed
      expect(cur.passes[0].tiers[0].premium).toBe('S1-01P');
    });

    it('a second run changes nothing; no S1 pass → nothing', () => {
      const once = config.upgrade(stored(), all);
      expect(config.upgrade(once, all)).toBeNull();
      const noS1 = stored();
      noS1.passes = noS1.passes.filter((p) => p.id !== 'S1');
      expect(config.upgrade(noS1, all)).toBeNull();
      expect(config.upgrade(null, all)).toBeNull();
    });

    it('stops while a final id is not in the catalog (writes nothing)', () => {
      expect(() => config.upgrade(stored(), (c) => c !== 'TRL-042')).toThrow(
        /1 final id\(s\) not in the catalog yet \(TRL-042\)/,
      );
      expect(config.missingFinalIds((c) => c !== 'ENG-006')).toEqual([
        'ENG-006',
      ]);
    });

    it('stops on a placeholder with no final id', () => {
      const cur = stored();
      cur.passes[0].tiers[0].premium = 'S1-31P';
      expect(() => config.upgrade(cur, all)).toThrow(/no final id for S1-31P/);
    });
  });
});

// ---------------------------------------------------------------------------
// The dev grant rewrite: a small in-memory `reward_grants`.
// ---------------------------------------------------------------------------

const get = (doc: Row, path: string): unknown =>
  path.split('.').reduce<any>((v, k) => (v == null ? undefined : v[k]), doc);
const set = (doc: Row, path: string, value: unknown) => {
  const keys = path.split('.');
  let cur = doc;
  for (const k of keys.slice(0, -1)) cur = cur[k] ??= {};
  cur[keys[keys.length - 1]] = value;
};
const unset = (doc: Row, path: string) => {
  const keys = path.split('.');
  const parent = get(doc, keys.slice(0, -1).join('.')) as Row | undefined;
  if (parent) delete parent[keys[keys.length - 1]];
};
const matches = (doc: Row, filter: Row) =>
  Object.entries(filter).every(([path, want]) => {
    const have = get(doc, path);
    if (want && typeof want === 'object' && '$in' in want) {
      return (want.$in as unknown[]).some((v) => String(v) === String(have));
    }
    return String(have) === String(want);
  });

function fakeDb(rows: Row[]) {
  const coll = {
    find: (filter: Row) => ({
      toArray: async () =>
        structuredClone(rows.filter((r) => matches(r, filter))),
    }),
    updateOne: async (filter: Row, update: Row) => {
      const doc = rows.find((r) => matches(r, filter));
      if (!doc) return { modifiedCount: 0 };
      for (const [p, v] of Object.entries(update.$set ?? {})) set(doc, p, v);
      for (const p of Object.keys(update.$unset ?? {})) unset(doc, p);
      return { modifiedCount: 1 };
    },
  };
  return { collection: () => coll } as Db;
}

const grantRow = (
  id: string,
  user: string,
  code: string,
  status = 'pending_catalog',
  passId = 'S1',
): Row => ({
  _id: id,
  userId: user,
  kind: 'battle_pass',
  grantKey: `battle_pass:${passId}:x:${id}:${user}`,
  status: 'complete',
  rc: null,
  item: { itemCode: code, status, assetType: null, assetId: null },
  meta: { passId, track: 'premium', tier: 1 },
});

describe('dev grant rewrite bf30S1GrantRewrite (Maulik §91.4)', () => {
  const rowsNow = () => [
    grantRow('g1', 'u1', 'S1-01P'),
    grantRow('g2', 'u1', 'S1-03F'),
    grantRow('g3', 'u2', 'S1-01P'),
    // not touched: Rename Card, already granted, another pass
    grantRow('g4', 'u2', 'RNC-001', 'granted'),
    grantRow('g5', 'u2', 'S1-02P', 'granted'),
    grantRow('g6', 'u3', 'S1-01P', 'pending_catalog', 'BP1'),
  ];

  it('uses the tag the payout sweep looks for', () => {
    expect(grants.TAG).toBe(BF30_GRANT_REWRITE);
    expect(grants.FINAL_IDS).toEqual(FINAL);
  });

  it('dry run: counts only, writes nothing', async () => {
    const rows = rowsNow();
    const before = structuredClone(rows);
    const p = await grants.plan(fakeDb(rows), { hasItem: all });
    expect(p).toMatchObject({
      toRewrite: 3,
      players: 2,
      byCode: { 'S1-01P': 2, 'S1-03F': 1 },
      rewritten: 0,
      missingFinalIds: [],
    });
    expect(rows).toEqual(before);
  });

  it('moves each placeholder grant to its final id, back to pending, marked; a rerun changes nothing', async () => {
    const rows = rowsNow();
    const db = fakeDb(rows);
    expect(await grants.rewrite(db, { hasItem: all })).toBe(3);
    const g1 = rows.find((r) => r._id === 'g1')!;
    expect(g1).toMatchObject({
      status: 'pending',
      item: { itemCode: 'CAR-034', status: 'pending' },
      meta: { rewrittenFrom: 'S1-01P', rewrite: BF30_GRANT_REWRITE },
    });
    expect(rows.find((r) => r._id === 'g2')!.item.itemCode).toBe('CAR-035');
    expect(rows.find((r) => r._id === 'g4')!.item.itemCode).toBe('RNC-001');
    expect(rows.find((r) => r._id === 'g5')!.item.itemCode).toBe('S1-02P');
    expect(rows.find((r) => r._id === 'g6')!.item.itemCode).toBe('S1-01P');

    const again = await grants.plan(db, { hasItem: all });
    expect(again).toMatchObject({
      toRewrite: 0,
      rewritten: 3,
      rewrittenByStatus: { 'pending/pending': 3 },
    });
    expect(await grants.rewrite(db, { hasItem: all })).toBe(0);
  });

  it('only the given players when scoped (e2e)', async () => {
    const rows = rowsNow();
    expect(
      await grants.rewrite(fakeDb(rows), { hasItem: all, userIds: ['u2'] }),
    ).toBe(1);
    expect(rows.find((r) => r._id === 'g1')!.item.itemCode).toBe('S1-01P');
  });

  it('stops while a final id is missing from the catalog, writing nothing', async () => {
    const rows = rowsNow();
    const before = structuredClone(rows);
    await expect(
      grants.rewrite(fakeDb(rows), { hasItem: (c) => c !== 'CAR-034' }),
    ).rejects.toThrow(/1 final id\(s\) not in the catalog yet/);
    expect(rows).toEqual(before);
    // nothing to rewrite → nothing to refuse
    await expect(
      grants.rewrite(fakeDb([]), { hasItem: () => false }),
    ).resolves.toBe(0);
  });

  it('down puts the placeholder back on grants the sweep has not granted yet', async () => {
    const rows = rowsNow();
    const db = fakeDb(rows);
    await grants.rewrite(db, { hasItem: all });
    // the sweep finished g1
    Object.assign(
      rows.find((r) => r._id === 'g1')!,
      {
        status: 'complete',
        item: { itemCode: 'CAR-034', status: 'granted' },
      },
    );
    await grants.down(db);
    expect(rows.find((r) => r._id === 'g1')!.item.itemCode).toBe('CAR-034');
    const g3 = rows.find((r) => r._id === 'g3')!;
    expect(g3).toMatchObject({
      status: 'complete',
      item: { itemCode: 'S1-01P', status: 'pending_catalog' },
    });
    expect(g3.meta.rewrite).toBeUndefined();
  });
});
