import {
  LAUNCH_SUB_TIER_SIZE,
  RANK_DEFAULTS,
  upgradeStoredRank,
} from './keys/rank.schema';
import {
  PROSPERITY_DEFAULTS,
  upgradeStoredProsperity,
} from './keys/prosperity.schema';
import { CONFIG_REGISTRY } from './keys/registry';

type Doc = Record<string, unknown>;
type CarryMigration = {
  SUB_TIER_SIZE: Record<string, number>;
  carryPctFor(xp: number, size: number): { pct: number; exact: boolean };
  upgradeRank(p: unknown): { payload: Doc; inexact: Doc[] } | null;
  upgradeProsperity(p: unknown): { payload: Doc; dropped: unknown } | null;
  plan(db: unknown): Promise<Record<string, Doc>>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261130140000-bf34bRankCarryPct.js') as CarryMigration;

/** Pre-NEW-10 stored rank table (`xp` per row), as on dev today. */
const OLD_RANK = {
  streak_scope: 'session',
  soft_reset: {
    sultan_x: { rank: 'ameer', sub_tier: 3, xp: 750 },
    malik: { rank: 'fursan', sub_tier: 3, xp: 565 },
    ameer: { rank: 'saqr', sub_tier: 3, xp: 375 },
    fursan: { rank: 'saqr', sub_tier: 2, xp: 250 },
    saqr: { rank: 'saqr', sub_tier: 1, xp: 125 },
    salik: { rank: 'salik', sub_tier: null, xp: 0 },
  },
};
const OLD_PROSPERITY = {
  ...PROSPERITY_DEFAULTS,
  applies_to: [
    'match',
    'mission',
    'daily_bonus',
    'club_challenge',
    'milestone',
  ],
};

/** Just enough of the Mongo driver for this migration (`config_entries`). */
function fakeDb(rows: Doc[]) {
  let id = 0;
  const matches = (d: Doc, q: Doc) =>
    Object.entries(q).every(([k, v]) => d[k] === v);
  const coll = {
    findOne: async (q: Doc) => rows.find((d) => matches(d, q)) ?? null,
    find: (q: Doc) => {
      let list = rows.filter((d) => matches(d, q));
      const cursor = {
        sort: (s: { version: number }) => {
          list = [...list].sort(
            (a, b) =>
              s.version * ((a.version as number) - (b.version as number)),
          );
          return cursor;
        },
        limit: (n: number) => {
          list = list.slice(0, n);
          return cursor;
        },
        toArray: async () => list,
      };
      return cursor;
    },
    insertOne: async (doc: Doc) => {
      rows.push({ _id: `new-${++id}`, ...doc });
    },
    updateOne: async (q: Doc, u: { $set: Doc }) => {
      const row = rows.find((d) => matches(d, q));
      if (row) Object.assign(row, u.$set);
    },
    deleteOne: async (q: Doc) => {
      const i = rows.findIndex((d) => matches(d, q));
      if (i >= 0) rows.splice(i, 1);
    },
  };
  return { collection: () => coll };
}

const row = (
  key: string,
  version: number,
  status: string,
  payload: unknown,
) => ({
  _id: `${key}-${version}`,
  key,
  version,
  status,
  payload,
});
const activeOf = (rows: Doc[], key: string) =>
  rows.filter((r) => r.key === key && r.status === 'active');

describe('BF34b migration bf34bRankCarryPct (NEW-10, NEW-1)', () => {
  it('uses the same sub-tier sizes as the server', () => {
    expect(migration.SUB_TIER_SIZE).toEqual(LAUNCH_SUB_TIER_SIZE);
  });

  it('NEW-10: the stored xp table becomes the carry % table (750·565·375·250·125·0)', () => {
    const out = migration.upgradeRank(OLD_RANK);
    expect(out?.payload).toEqual(RANK_DEFAULTS);
    expect(out?.inexact).toEqual([]);
    // Same answer as the server's read hook.
    expect(upgradeStoredRank(OLD_RANK)).toEqual(out?.payload);
    expect(migration.upgradeRank(RANK_DEFAULTS)).toBeNull();
    expect(CONFIG_REGISTRY.rank.schema.safeParse(out?.payload).success).toBe(
      true,
    );
  });

  it('NEW-10: an xp no whole % reaches is listed as inexact', () => {
    const edited = {
      ...OLD_RANK,
      soft_reset: {
        ...OLD_RANK.soft_reset,
        malik: { rank: 'fursan', sub_tier: 3, xp: 562 },
      },
    };
    const out = migration.upgradeRank(edited);
    expect(out?.inexact).toEqual([
      { peak: 'malik', xp: 562, carry_pct: 75, xp_after: 565 },
    ]);
  });

  it('NEW-1: drops applies_to from prosperity', () => {
    const out = migration.upgradeProsperity(OLD_PROSPERITY);
    expect(out?.payload).toEqual(PROSPERITY_DEFAULTS);
    expect(upgradeStoredProsperity(OLD_PROSPERITY)).toEqual(out?.payload);
    expect(migration.upgradeProsperity(PROSPERITY_DEFAULTS)).toBeNull();
  });

  it('up adds one active version per key; a second up changes nothing; down restores', async () => {
    const rows: Doc[] = [
      row('rank', 1, 'retired', OLD_RANK),
      row('rank', 2, 'active', OLD_RANK),
      row('rank', 3, 'draft', OLD_RANK),
      row('prosperity', 1, 'active', OLD_PROSPERITY),
      row('lobby', 1, 'active', { untouched: true }),
    ];
    const db = fakeDb(rows);

    const before = await migration.plan(db);
    expect(before.rank).toMatchObject({
      replace: true,
      active: { version: 2 },
    });
    expect(before.prosperity).toMatchObject({ replace: true });

    await migration.up(db);
    const [rank] = activeOf(rows, 'rank');
    expect(rank).toMatchObject({
      version: 4,
      previousVersion: 2,
      migration: 'bf34bRankCarryPct',
      payload: RANK_DEFAULTS,
    });
    expect(rows.find((r) => r._id === 'rank-2')?.status).toBe('retired');
    expect(rows.find((r) => r._id === 'rank-3')?.status).toBe('draft');
    const [prosperity] = activeOf(rows, 'prosperity');
    expect(prosperity).toMatchObject({
      version: 2,
      payload: PROSPERITY_DEFAULTS,
    });

    const count = rows.length;
    await migration.up(db);
    expect(rows).toHaveLength(count);
    expect((await migration.plan(db)).rank).toMatchObject({ replace: false });

    await migration.down(db);
    expect(rows.some((r) => r.migration === 'bf34bRankCarryPct')).toBe(false);
    expect(activeOf(rows, 'rank')[0]).toMatchObject({ version: 2 });
    expect(activeOf(rows, 'prosperity')[0]).toMatchObject({ version: 1 });
    expect(activeOf(rows, 'lobby')).toHaveLength(1);
  });

  it('up does nothing on an empty database (the server seeds the new default)', async () => {
    const rows: Doc[] = [];
    await migration.up(fakeDb(rows));
    expect(rows).toEqual([]);
  });
});
