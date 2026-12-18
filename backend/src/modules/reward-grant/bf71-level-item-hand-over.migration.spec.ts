import { Types } from 'mongoose';
import { LEVEL_REWARDS_DEFAULTS } from '../config/keys/level-rewards.schema';
import { RewardGrantSchema } from './schemas/reward-grant.schema';
import { levelUpKey } from './level-reward.service';

type Doc = Record<string, any>;
type Migration = {
  INDEXES: { keys: Doc; options: Doc }[];
  up(db: unknown, client: unknown, opts: { settleMs: number }): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261217120000-bf71LevelItemHandOver.js') as Migration;

const up = (db: unknown) => migration.up(db, null, { settleMs: 0 });

/** Small in-memory stand-in for the four collections. */
function fakeDb(users: Doc[], grants: Doc[], noInventory: unknown[] = []) {
  const indexes = new Set<string>();
  const asked = (filter: Doc, id: unknown) =>
    filter.userId.$in.some((x: unknown) => String(x) === String(id));
  const cols: Record<string, Doc> = {
    users: { find: () => ({ toArray: async () => users }) },
    config_entries: {
      findOne: async () => ({
        payload: structuredClone(LEVEL_REWARDS_DEFAULTS),
      }),
    },
    'player-inventory': {
      find: (f: Doc) => ({
        toArray: async () =>
          users
            .filter((u) => !noInventory.includes(u._id) && asked(f, u._id))
            .map((u) => ({ userId: u._id })),
      }),
    },
    reward_grants: {
      listIndexes: () => ({
        toArray: async () => [...indexes].map((name) => ({ name })),
      }),
      createIndex: async (_k: Doc, o: Doc) => indexes.add(o.name),
      dropIndex: async (name: string) => indexes.delete(name),
      find: (f: Doc) => ({
        toArray: async () => grants.filter((g) => asked(f, g.userId)),
      }),
      bulkWrite: async (ops: Doc[]) => {
        let upsertedCount = 0;
        for (const { updateOne: op } of ops) {
          if (grants.some((g) => g.grantKey === op.filter.grantKey)) continue;
          grants.push({ ...op.update.$setOnInsert });
          upsertedCount += 1;
        }
        return { upsertedCount };
      },
      deleteMany: async (f: Doc) => {
        const gone = grants.filter(
          (g) =>
            g.meta?.migration === f['meta.migration'] &&
            g.item?.status === f['item.status'],
        );
        for (const g of gone) grants.splice(grants.indexOf(g), 1);
        return { deletedCount: gone.length };
      },
    },
  };
  return { db: { collection: (n: string) => cols[n] }, indexes };
}

describe('migration bf71LevelItemHandOver', () => {
  beforeEach(() =>
    jest.spyOn(console, 'log').mockImplementation(() => undefined),
  );
  afterEach(() => jest.restoreAllMocks());

  const id = () => new Types.ObjectId();

  it('adds the missing levels only, waiting for their item, without RC', async () => {
    const [a, b, c] = [id(), id(), id()];
    const paid = {
      userId: a,
      grantKey: levelUpKey(String(a), 2),
      rc: { granted: 50 },
      item: { status: 'granted' },
    };
    const grants: Doc[] = [paid];
    const { db } = fakeDb(
      [{ _id: a, level: 3 }, { _id: b }, { _id: c, level: 9 }],
      grants,
      [c], // no inventory: nothing can be given
    );
    await up(db);
    await up(db);

    expect(grants[0]).toBe(paid);
    expect(grants.slice(1).map((g) => g.grantKey)).toEqual([
      levelUpKey(String(a), 1),
      levelUpKey(String(a), 3),
      levelUpKey(String(b), 1),
    ]);
    expect(grants[2]).toMatchObject({
      kind: 'level_up',
      status: 'complete',
      rc: null,
      item: {
        itemCode: LEVEL_REWARDS_DEFAULTS.levels[2].item_id,
        status: 'pending_catalog',
      },
      meta: { level: 3, migration: 'bf71' },
    });
  });

  it('a level above the cap stops at L50', async () => {
    const grants: Doc[] = [];
    await up(fakeDb([{ _id: id(), level: 62 }], grants).db);
    expect(grants).toHaveLength(50);
  });

  it('down removes the rows still waiting and the indexes; a given item stays', async () => {
    const grants: Doc[] = [];
    const { db, indexes } = fakeDb([{ _id: id(), level: 2 }], grants);
    await up(db);
    expect(indexes.size).toBe(2);
    grants[0].item.status = 'granted';
    await migration.down(db);
    expect(grants.map((g) => g.meta.level)).toEqual([1]);
    expect(indexes.size).toBe(0);
  });

  it('builds the same indexes as the schema', () => {
    const own = RewardGrantSchema.indexes().map(([keys, o]) => ({
      keys,
      name: o?.name,
      partial: o?.partialFilterExpression,
    }));
    for (const { keys, options } of migration.INDEXES) {
      expect(own).toContainEqual({
        keys,
        name: options.name,
        partial: options.partialFilterExpression,
      });
    }
  });
});
