import { buildDefaultRankConfigPayload } from './defaults/default-rank-config';

type Doc = Record<string, unknown> & { _id: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261017130000-rankConfigGdd.js') as Migration;

/** In-memory stand-in for the collection calls the migration makes. */
function fakeDb(seed: Doc[]) {
  const docs = seed.map((d) => ({ ...d }));
  let nextId = 100;
  const matches = (doc: Doc, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([k, v]) => doc[k] === v);
  const assertSingleActive = () => {
    if (docs.filter((d) => d.status === 'active').length > 1) {
      throw new Error('duplicate key: two active rank configs');
    }
  };
  const coll = {
    findOne: async (filter: Record<string, unknown>) =>
      docs.find((d) => matches(d, filter)) ?? null,
    find: () => ({
      sort: () => ({
        limit: () => ({
          toArray: async () =>
            [...docs]
              .sort((a, b) => Number(b.version) - Number(a.version))
              .slice(0, 1),
        }),
      }),
    }),
    insertOne: async (doc: Record<string, unknown>) => {
      const _id = nextId++;
      docs.push({ ...doc, _id });
      assertSingleActive();
      return { insertedId: _id };
    },
    updateOne: async (
      filter: Record<string, unknown>,
      update: { $set: Record<string, unknown> },
    ) => {
      const doc = docs.find((d) => matches(d, filter));
      if (doc) Object.assign(doc, update.$set);
      assertSingleActive();
    },
    deleteOne: async (filter: Record<string, unknown>) => {
      const at = docs.findIndex((d) => matches(d, filter));
      if (at >= 0) docs.splice(at, 1);
    },
  };
  return { db: { collection: () => coll }, docs };
}

const oldActive: Doc = {
  _id: 1,
  version: 3,
  status: 'active',
  ladder: [{ rank: 5, subTierCount: 3, xpPerSubTier: 200 }],
  driftDuel: { winBaseXp: 25, dpDominanceXp: 8 },
  elimination: { placementXp: [{ place: 6, xp: -8 }], lastPlaceXp: -15 },
  inputCaps: {
    maxDriftScore: 123,
    maxHighestSingleDriftScore: 45,
    maxSpeedKmh: 300,
  },
};

describe('20261017130000-rankConfigGdd migration', () => {
  it('activates a new version with the 2026-10-17 GDD values and keeps inputCaps', async () => {
    const { db, docs } = fakeDb([oldActive]);
    await migration.up(db);

    const active = docs.filter((d) => d.status === 'active');
    expect(active).toHaveLength(1);
    const gdd = active[0];
    // The 2026-10-17 values; 20261021105956 later moves them to the 2026-10-21 GDD.
    const defaults = buildDefaultRankConfigPayload();
    const ladder = [300, 500, 750, 1000, 1250, 5000];

    expect(gdd.version).toBe(4);
    expect(gdd.previousActiveId).toBe(1);
    expect(gdd.ladder).toEqual(
      defaults.ladder.map((tier, i) => ({ ...tier, xpPerSubTier: ladder[i] })),
    );
    expect(gdd.demotion).toEqual(defaults.demotion);
    expect(gdd.decay).toEqual(defaults.decay);
    expect(gdd.driftDuel).toEqual({
      ...defaults.driftDuel,
      lossVs1HigherMult: 1.0,
      lossVs2PlusHigherMult: 1.0,
    });
    expect(gdd.elimination).toEqual(defaults.elimination);
    expect(gdd.lowRankCushion).toEqual(defaults.lowRankCushion);
    expect(gdd.inputCaps).toEqual(oldActive.inputCaps);
    expect(docs.find((d) => d._id === 1)?.status).toBe('inactive');
  });

  it('is idempotent and reverts to the previous active version', async () => {
    const { db, docs } = fakeDb([oldActive]);
    await migration.up(db);
    await migration.up(db);
    expect(docs).toHaveLength(2);

    await migration.down(db);
    await migration.down(db);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ _id: 1, status: 'active' });
  });

  it('works on an empty collection', async () => {
    const { db, docs } = fakeDb([]);
    await migration.up(db);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({
      version: 1,
      status: 'active',
      previousActiveId: null,
    });
  });
});
