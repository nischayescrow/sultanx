import { CONFIG_REGISTRY } from '@/modules/config/keys/registry';
import { ECONOMY_DEFAULTS } from '@/modules/config/keys/economy.schema';

type Doc = Record<string, unknown> & { _id?: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261024055204-mf5RewardConfig.js') as Migration;

/** In-memory collections: equality filters and the few ops the migration uses. */
function fakeDb(seed: Record<string, Doc[]>) {
  const store: Record<string, Doc[]> = {};
  const indexes: Record<string, string[]> = {};
  let nextId = 100;
  const test = (doc: Doc, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([k, v]) => doc[k] === v);
  const coll = (name: string) => {
    const docs = (store[name] ??= (seed[name] ?? []).map((d) =>
      structuredClone(d),
    ));
    return {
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
        const keys = docs.filter((d) => d.status === 'active').map((d) => d.key);
        if (new Set(keys).size !== keys.length) {
          throw new Error('duplicate key: two active versions of one key');
        }
      },
      deleteOne: async (f: Record<string, unknown>) => {
        const at = docs.findIndex((d) => test(d, f));
        if (at >= 0) docs.splice(at, 1);
      },
      createIndex: async (_keys: unknown, opts: { name: string }) => {
        const list = (indexes[name] ??= []);
        if (!list.includes(opts.name)) list.push(opts.name);
      },
      dropIndex: async (indexName: string) => {
        indexes[name] = (indexes[name] ?? []).filter((n) => n !== indexName);
      },
    };
  };
  return { db: { collection: coll }, store, indexes };
}

/** Dev today: economy v1 from M03 (no MF5 fields). */
const M03_ECONOMY = { level_up_rc: 50, base_pay_rc: 10, rc_daily_alert: 360 };
const seed = () => ({
  config_entries: [
    { _id: 1, key: 'economy', version: 1, status: 'active', payload: M03_ECONOMY },
    { _id: 2, key: 'rank', version: 2, status: 'active', payload: {} },
  ],
});

describe('migration 20261024055204-mf5RewardConfig', () => {
  it('up: economy v2 = the stored values + MF5 GDD defaults, valid for the registry schema; v1 retired', async () => {
    const { db, store, indexes } = fakeDb(seed());
    await migration.up(db);

    const economy = store.config_entries.filter((d) => d.key === 'economy');
    const active = economy.find((d) => d.status === 'active')!;
    expect(active.version).toBe(2);
    // MF5 predates M22's regular_rc_per_day: the migration doesn't store it; the schema fills it in on read (below)
    const { regular_rc_per_day: _m22, ...mf5Defaults } = ECONOMY_DEFAULTS;
    expect(active.payload).toEqual(mf5Defaults);
    expect(CONFIG_REGISTRY.economy.schema.parse(active.payload)).toEqual(
      ECONOMY_DEFAULTS,
    );
    expect(economy.find((d) => d.version === 1)!.status).toBe('retired');
    expect(indexes.reward_grants).toEqual([
      'grantKey_1_unique',
      'userId_1_kind_1',
      'item.status_1_item.itemCode_1',
    ]);
    expect(indexes.reward_season_runs).toEqual(['seasonId_1_unique']);
  });

  it('up keeps a stored value and runs twice without a second version', async () => {
    const s = seed();
    (s.config_entries[0].payload as Record<string, unknown>).level_up_rc = 60;
    const { db, store } = fakeDb(s);
    await migration.up(db);
    await migration.up(db);
    const economy = store.config_entries.filter((d) => d.key === 'economy');
    expect(economy).toHaveLength(2);
    expect(
      (economy.find((d) => d.status === 'active')!.payload as Record<string, unknown>)
        .level_up_rc,
    ).toBe(60);
  });

  it('down restores economy v1 and drops the indexes', async () => {
    const { db, store, indexes } = fakeDb(seed());
    await migration.up(db);
    await migration.down(db);
    const economy = store.config_entries.filter((d) => d.key === 'economy');
    expect(economy).toHaveLength(1);
    expect(economy[0]).toMatchObject({ version: 1, status: 'active' });
    expect(indexes.reward_grants).toEqual([]);
    expect(indexes.reward_season_runs).toEqual([]);
  });
});
