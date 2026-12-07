import { buildDefaultRankConfigPayload } from './defaults/default-rank-config';

type Doc = Record<string, unknown> & { _id: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261021105956-rankConfigGdd20261021.js') as Migration;

const get = (doc: Doc, path: string): unknown =>
  path
    .split('.')
    .reduce<unknown>(
      (v, k) => (v as Record<string, unknown> | undefined)?.[k],
      doc,
    );

/** Filters the migration uses: equality and `{ $exists }`. */
function matches(doc: Doc, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([k, v]) => {
    if (v && typeof v === 'object' && '$exists' in v) {
      return (
        (get(doc, k) !== undefined) === (v as { $exists: boolean }).$exists
      );
    }
    return get(doc, k) === v;
  });
}

/** In-memory stand-in for the collection calls the migration makes. */
function fakeDb(seed: Record<string, Doc[]>) {
  const data: Record<string, Doc[]> = Object.fromEntries(
    Object.entries(seed).map(([name, docs]) => [
      name,
      docs.map((d) => structuredClone(d)),
    ]),
  );
  let nextId = 100;
  const collection = (name: string) => {
    const docs = (data[name] ??= []);
    return {
      findOne: async (filter: Record<string, unknown>) =>
        docs.find((d) => matches(d, filter)) ?? null,
      find: (filter: Record<string, unknown> = {}) => {
        const hits = () => docs.filter((d) => matches(d, filter));
        return {
          sort: () => ({
            limit: () => ({
              toArray: async () =>
                [...hits()]
                  .sort((a, b) => Number(b.version) - Number(a.version))
                  .slice(0, 1),
            }),
          }),
          async *[Symbol.asyncIterator]() {
            for (const d of hits()) yield d;
          },
        };
      },
      insertOne: async (doc: Record<string, unknown>) => {
        const _id = nextId++;
        docs.push({ ...doc, _id });
        return { insertedId: _id };
      },
      updateOne: async (
        filter: Record<string, unknown>,
        update: {
          $set?: Record<string, unknown>;
          $unset?: Record<string, unknown>;
        },
      ) => {
        const doc = docs.find((d) => matches(d, filter));
        if (!doc) return;
        Object.assign(doc, update.$set ?? {});
        for (const k of Object.keys(update.$unset ?? {})) delete doc[k];
        if (docs.filter((d) => d.status === 'active').length > 1) {
          throw new Error('duplicate key: two active rank configs');
        }
      },
      deleteOne: async (filter: Record<string, unknown>) => {
        const at = docs.findIndex((d) => matches(d, filter));
        if (at >= 0) docs.splice(at, 1);
      },
    };
  };
  return { db: { collection }, data };
}

// The 2026-10-17 ladder: Salik 300 · Saqr 500 · Fursan 750 · Ameer 1,000 ·
// Malik 1,250 · Sultan X 5,000 (entries 300 / 1,800 / 4,050 / 7,050 / 10,800).
const OLD_LADDER = [
  { rank: 6, subTierCount: 0, xpPerSubTier: 300 },
  { rank: 5, subTierCount: 3, xpPerSubTier: 500 },
  { rank: 4, subTierCount: 3, xpPerSubTier: 750 },
  { rank: 3, subTierCount: 3, xpPerSubTier: 1000 },
  { rank: 2, subTierCount: 3, xpPerSubTier: 1250 },
  { rank: 1, subTierCount: 0, xpPerSubTier: 5000 },
];

const oldActive: Doc = {
  _id: 1,
  version: 5,
  status: 'active',
  source: 'gdd-rank-algorithm',
  ladder: OLD_LADDER,
  demotion: { enabled: false, softLandingPercent: 0.75 },
  decay: { enabled: false, xpPerDay: 20 },
  driftDuel: {
    winBaseXp: 350,
    lossVs1HigherMult: 1,
    lossVs2PlusHigherMult: 1,
  },
  elimination: { placementXp: [{ place: 1, xp: 30 }] },
  inputCaps: { maxDriftScore: 123 },
};

const state = (
  _id: number,
  rank: number,
  subTier: number,
  rankXp: number,
  seasonId = 1,
): Doc => ({
  _id,
  userId: `u${_id}`,
  seasonId,
  rank,
  subTier,
  rankXp,
  peakRankThisSeason: rank,
});

function world() {
  return fakeDb({
    rankConfigs: [oldActive],
    seasons: [{ _id: 1, seasonId: 1, isActive: true }],
    'player-rank-state': [
      state(11, 6, 0, 250), // C 250 → Saqr I 50
      state(12, 5, 2, 100), // C 300 + 500 + 100 = 900 → Saqr II 200
      state(13, 2, 1, 0), // Malik I entry 7,050 → Malik I 100
      state(14, 1, 0, 100), // Sultan X 10,900 → Malik II 1,950 (peak stays Sultan X)
      state(15, 6, 0, 0), // Salik 0 stays
      state(16, 1, 0, 3000, 0), // 13,800 → Sultan X 850 (old season: users untouched)
    ],
    users: [11, 12, 13, 14, 15, 16].map((n) => ({
      _id: `u${n}` as unknown as number,
      rank: 0,
    })),
  });
}

describe('20261021105956-rankConfigGdd20261021 migration', () => {
  it('activates the 2026-10-21 ladder and tables (×0.8, cushion); inputCaps carry over', async () => {
    const { db, data } = world();
    await migration.up(db);

    const configs = data.rankConfigs;
    const active = configs.filter((d) => d.status === 'active');
    expect(active).toHaveLength(1);
    const gdd = active[0];
    const defaults = buildDefaultRankConfigPayload();
    expect(gdd.version).toBe(6);
    expect(gdd.previousActiveId).toBe(1);
    expect(gdd.ladder).toEqual(defaults.ladder);
    // Equal to the code defaults; an admin test value (winBaseXp 350) is dropped.
    expect(gdd.driftDuel).toEqual(defaults.driftDuel);
    expect(gdd.elimination).toEqual(defaults.elimination);
    expect(gdd.lowRankCushion).toEqual(defaults.lowRankCushion);
    expect(gdd.demotion).toMatchObject({ enabled: false });
    expect(gdd.decay).toMatchObject({ enabled: false });
    expect(gdd.inputCaps).toEqual(oldActive.inputCaps);
    expect(configs.find((d) => d._id === 1)?.status).toBe('inactive');
  });

  it('re-tiers rank states by cumulative RXP and syncs users.rank for the active season', async () => {
    const { db, data } = world();
    await migration.up(db);

    const pick = (d: Doc) => [
      d.rank,
      d.subTier,
      d.rankXp,
      d.peakRankThisSeason,
    ];
    const rows = Object.fromEntries(
      data['player-rank-state'].map((d) => [d._id, pick(d)]),
    );
    expect(rows).toEqual({
      11: [5, 1, 50, 5],
      12: [5, 2, 200, 5],
      13: [2, 1, 100, 2],
      14: [2, 2, 1950, 1],
      15: [6, 0, 0, 6],
      16: [1, 0, 850, 1],
    });
    const users = Object.fromEntries(data.users.map((u) => [u._id, u.rank]));
    expect(users).toEqual({
      u11: 5,
      u12: 5,
      u13: 2,
      u14: 2,
      u15: 6,
      u16: 0,
    });
  });

  it('is idempotent and down restores the previous config, rows and users', async () => {
    const { db, data } = world();
    const before = structuredClone(data['player-rank-state']);
    await migration.up(db);
    await migration.up(db);
    expect(data.rankConfigs).toHaveLength(2);
    expect(data['player-rank-state'].find((d) => d._id === 11)?.rank).toBe(5);

    await migration.down(db);
    await migration.down(db);
    expect(data.rankConfigs).toHaveLength(1);
    expect(data.rankConfigs[0]).toMatchObject({ _id: 1, status: 'active' });
    expect(data['player-rank-state']).toEqual(before);
    expect(data.users.find((u) => u._id === ('u14' as unknown))?.rank).toBe(1);
  });

  it('finishes a partial run: rows already re-tiered are skipped', async () => {
    const { db, data } = world();
    const row = data['player-rank-state'].find((d) => d._id === 11)!;
    Object.assign(row, {
      rank: 5,
      subTier: 1,
      rankXp: 50,
      m03Retier: { rank: 6, subTier: 0, rankXp: 250, peakRankThisSeason: 6 },
    });
    await migration.up(db);
    expect(row).toMatchObject({ rank: 5, subTier: 1, rankXp: 50 });
  });

  it('reads each row on the ladder that was active when it was last written', async () => {
    // Pre-GDD ladder: Salik 300 · Saqr 3×200 · … (20261017130000 did not re-tier rows).
    const legacy: Doc = {
      _id: 1,
      version: 1,
      status: 'inactive',
      ladder: [
        { rank: 6, subTierCount: 0, xpPerSubTier: 300 },
        { rank: 5, subTierCount: 3, xpPerSubTier: 200 },
        { rank: 4, subTierCount: 3, xpPerSubTier: 300 },
        { rank: 3, subTierCount: 3, xpPerSubTier: 400 },
        { rank: 2, subTierCount: 3, xpPerSubTier: 500 },
        { rank: 1, subTierCount: 0, xpPerSubTier: 2000 },
      ],
      createdAt: new Date('2026-09-01T00:00:00Z'),
    };
    const gdd1017: Doc = {
      ...oldActive,
      _id: 2,
      previousActiveId: 1,
      createdAt: new Date('2026-10-17T13:00:00Z'),
    };
    const { db, data } = fakeDb({
      rankConfigs: [legacy, gdd1017],
      seasons: [],
      'player-rank-state': [
        // Saqr II 100 on the legacy ladder: 300 + 200 + 100 = 600 → Saqr I 400.
        {
          ...state(21, 5, 2, 100),
          updatedAt: new Date('2026-10-10T00:00:00Z'),
        },
        // Saqr II 100 on the 2026-10-17 ladder: 300 + 500 + 100 = 900 → Saqr II 200.
        {
          ...state(22, 5, 2, 100),
          updatedAt: new Date('2026-10-18T00:00:00Z'),
        },
      ],
      users: [],
    });
    await migration.up(db);
    const rows = data['player-rank-state'];
    expect(rows.find((d) => d._id === 21)).toMatchObject({
      rank: 5,
      subTier: 1,
      rankXp: 400,
    });
    expect(rows.find((d) => d._id === 22)).toMatchObject({
      rank: 5,
      subTier: 2,
      rankXp: 200,
    });
    expect(data.rankConfigs.find((d) => d.status === 'active')).toMatchObject({
      previousActiveId: 2,
      version: 6,
    });
  });
});
