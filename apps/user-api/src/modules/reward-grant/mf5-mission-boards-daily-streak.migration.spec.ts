import { CONFIG_REGISTRY } from '@/modules/config/keys/registry';
import { MISSION_BOARDS_DEFAULTS } from '@/modules/config/keys/mission-boards.schema';

type Doc = Record<string, unknown> & { _id?: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261026062816-mf5MissionBoardsDailyStreak.js') as Migration;

/** In-memory collections: equality filters and the few ops the migration uses. */
function fakeDb(seed: Doc[]) {
  const docs = seed.map((d) => structuredClone(d));
  let nextId = 100;
  const test = (doc: Doc, f: Record<string, unknown>) =>
    Object.entries(f).every(([k, v]) => doc[k] === v);
  const coll = {
    findOne: async (f: Record<string, unknown>) =>
      docs.find((d) => test(d, f)) ?? null,
    find: (f: Record<string, unknown>) => ({
      sort: () => ({
        limit: () => ({
          toArray: async () =>
            docs
              .filter((d) => test(d, f))
              .sort((a, b) => Number(b.version) - Number(a.version))
              .slice(0, 1),
        }),
      }),
    }),
    insertOne: async (doc: Doc) => {
      docs.push({ ...doc, _id: nextId++ });
    },
    updateOne: async (
      f: Record<string, unknown>,
      update: { $set: Record<string, unknown> },
    ) => {
      const doc = docs.find((d) => test(d, f));
      if (doc) Object.assign(doc, update.$set);
      const active = docs.filter((d) => d.status === 'active').map((d) => d.key);
      if (new Set(active).size !== active.length) {
        throw new Error('duplicate key: two active versions of one key');
      }
    },
    deleteOne: async (f: Record<string, unknown>) => {
      const at = docs.findIndex((d) => test(d, f));
      if (at >= 0) docs.splice(at, 1);
    },
  };
  return { db: { collection: () => coll }, docs };
}

type Boards = typeof MISSION_BOARDS_DEFAULTS;

/** Dev before the fix: the 2026-10-24 seed (D24-S2 / D52-S2 = 4) with one BPXP edit. */
function oldSeed(): Boards {
  const boards = structuredClone(MISSION_BOARDS_DEFAULTS);
  for (const pass of boards.passes) {
    for (const m of pass.missions) {
      if (m.id === 'D24-S2' || m.id === 'D52-S2') {
        m.target = 4;
        m.text = { en: 'Achieve a 4 Win Streak in Drift Duel', ar: null };
      }
    }
  }
  boards.passes[0].missions.find((m) => m.id === 'W1-M1')!.bpxp = 118;
  return boards;
}

const find = (b: Boards, id: string) =>
  b.passes.flatMap((p) => p.missions).find((m) => m.id === id)!;

describe('migration 20261026062816-mf5MissionBoardsDailyStreak', () => {
  it('up: a new active version with D24-S2 / D52-S2 = 3; other values kept; valid for the current schema', async () => {
    const { db, docs } = fakeDb([
      { _id: 1, key: 'mission_boards', version: 1, status: 'active', payload: oldSeed() },
    ]);
    // The old version no longer validates (daily max 3).
    expect(
      CONFIG_REGISTRY.mission_boards.schema.safeParse(oldSeed()).success,
    ).toBe(false);

    await migration.up(db);
    await migration.up(db);

    expect(docs).toHaveLength(2);
    const active = docs.find((d) => d.status === 'active')!;
    expect(active.version).toBe(2);
    const payload = active.payload as Boards;
    for (const id of ['D24-S2', 'D52-S2']) {
      expect(find(payload, id)).toMatchObject({
        target: 3,
        text: { en: 'Achieve a 3 Win Streak in Drift Duel' },
        difficulty: 'medium',
        bpxp: 65,
      });
    }
    expect(find(payload, 'W1-M1').bpxp).toBe(118);
    expect(CONFIG_REGISTRY.mission_boards.schema.safeParse(payload).success).toBe(
      true,
    );
    expect(docs.find((d) => d.version === 1)!.status).toBe('retired');
  });

  it('up does nothing when the board is already fixed; down restores v1', async () => {
    const fixed = fakeDb([
      {
        _id: 1,
        key: 'mission_boards',
        version: 1,
        status: 'active',
        payload: structuredClone(MISSION_BOARDS_DEFAULTS),
      },
    ]);
    await migration.up(fixed.db);
    expect(fixed.docs).toHaveLength(1);

    const { db, docs } = fakeDb([
      { _id: 1, key: 'mission_boards', version: 1, status: 'active', payload: oldSeed() },
    ]);
    await migration.up(db);
    await migration.down(db);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ version: 1, status: 'active' });
  });
});
