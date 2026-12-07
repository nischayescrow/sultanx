import { CONFIG_REGISTRY } from '@/modules/config/keys/registry';
import { DAILY_REWARD_LAUNCH_WEEKS } from '@/modules/config/keys/daily-reward-weeks.schema';

type Doc = Record<string, unknown> & { _id?: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261023125605-mf4DailyRewardWeeks.js') as Migration;

/** In-memory collections: equality filters, `$exists`, `$or`, the few ops the migration uses. */
function fakeDb(seed: Record<string, Doc[]>) {
  const store: Record<string, Doc[]> = {};
  const indexes: Record<string, string[]> = {};
  let nextId = 100;
  const test = (doc: Doc, filter: Record<string, unknown>): boolean =>
    Object.entries(filter).every(([k, v]) => {
      if (k === '$or') {
        return (v as Record<string, unknown>[]).some((f) => test(doc, f));
      }
      if (v && typeof v === 'object' && '$exists' in v) {
        return k in doc === (v as { $exists: boolean }).$exists;
      }
      return doc[k] === v;
    });
  const coll = (name: string) => {
    const docs = (store[name] ??= (seed[name] ?? []).map((d) =>
      structuredClone(d),
    ));
    return {
      findOne: async (f: Record<string, unknown>) =>
        docs.find((d) => test(d, f)) ?? null,
      find: (f: Record<string, unknown>) => {
        const rows = () => docs.filter((d) => test(d, f));
        return {
          toArray: async () => rows(),
          sort: () => ({
            limit: () => ({
              toArray: async () =>
                rows()
                  .sort((a, b) => Number(b.version) - Number(a.version))
                  .slice(0, 1),
            }),
          }),
        };
      },
      insertOne: async (doc: Doc) => {
        docs.push({ ...doc, _id: nextId++ });
      },
      updateOne: async (
        f: Record<string, unknown>,
        update: { $set: Record<string, unknown> },
      ) => {
        const doc = docs.find((d) => test(d, f));
        if (doc) Object.assign(doc, update.$set);
        const keys = docs
          .filter((d) => d.status === 'active')
          .map((d) => d.key);
        if (new Set(keys).size !== keys.length) {
          throw new Error('duplicate key: two active versions of one key');
        }
      },
      deleteOne: async (f: Record<string, unknown>) => {
        const at = docs.findIndex((d) => test(d, f));
        if (at >= 0) docs.splice(at, 1);
      },
      deleteMany: async (f: Record<string, unknown>) => {
        for (let i = docs.length - 1; i >= 0; i--) {
          if (test(docs[i], f)) docs.splice(i, 1);
        }
      },
      bulkWrite: async (
        ops: {
          updateOne: {
            filter: { _id: unknown };
            update: {
              $set: Record<string, unknown>;
              $unset: Record<string, unknown>;
            };
          };
        }[],
      ) => {
        for (const { updateOne } of ops) {
          const doc = docs.find((d) => d._id === updateOne.filter._id);
          if (!doc) continue;
          Object.assign(doc, updateOne.update.$set);
          for (const k of Object.keys(updateOne.update.$unset)) delete doc[k];
        }
      },
      createIndex: async (_k: unknown, o: { name: string }) => {
        const list = (indexes[name] ??= []);
        if (!list.includes(o.name)) list.push(o.name);
      },
      indexes: async () => (indexes[name] ?? []).map((n) => ({ name: n })),
      dropIndex: async (n: string) => {
        indexes[name] = (indexes[name] ?? []).filter((x) => x !== n);
      },
    };
  };
  return { db: { collection: coll }, store, indexes };
}

const days = {
  day1: { rc: 50, lxp_boost: null },
  day2: { rc: 0, lxp_boost: { multiplier: 1.5, duration_s: 7200 } },
  day4: { rc: 100, lxp_boost: null },
  day6: { rc: 200, lxp_boost: { multiplier: 2, duration_s: 14400 } },
};
/** The M04 payload on dev: 8-week loop, anchor unset. */
const m04 = {
  days,
  rotation_anchor: null as string | null,
  // M04 names: the GDD's "Decal Pack (×3 Rare)" text.
  rotation: DAILY_REWARD_LAUNCH_WEEKS.map((w) => ({
    ...w,
    day3:
      w.day3.item_id === 'DEC-022'
        ? {
            ...w.day3,
            name: { en: 'Sand Dune Decal Pack (×3 Rare)', ar: null },
          }
        : w.day3.item_id === 'DEC-034'
          ? {
              ...w.day3,
              name: { en: 'City Lights Decal Pack (×3 Rare)', ar: null },
            }
          : w.day3,
  })),
  legacy_bumper: true,
};

const seed = (payload = m04) => ({
  config_entries: [
    { _id: 1, key: 'daily_reward', version: 1, status: 'active', payload },
  ],
  daily_reward_claims: [
    { _id: 11, weekKey: '2026-10-19', dayKey: '2026-10-21', rotationWeek: 1 },
    {
      _id: 12,
      weekKey: '2026-10-26',
      dayKey: '2026-10-26',
      rotationWeek: null,
    },
  ],
});

describe('migration mf4DailyRewardWeeks (MF4)', () => {
  it('up: daily_reward loses the loop; daily_reward_weeks v1 holds Launch weeks 1–8', async () => {
    const { db, store, indexes } = fakeDb(seed());
    await migration.up(db);

    const dr = store.config_entries.filter((d) => d.key === 'daily_reward');
    expect(dr.map((d) => [d.version, d.status])).toEqual([
      [1, 'retired'],
      [2, 'active'],
    ]);
    const next = dr[1].payload as Record<string, unknown>;
    // GDD 2026-10-24: 150 / 2× 2 h / 200 / 2× 4 h, one reward per day.
    expect(next).toEqual({
      days: {
        day1: { rc: 150, lxp_boost: null },
        day2: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 7200 } },
        day4: { rc: 200, lxp_boost: null },
        day6: { rc: 0, lxp_boost: { multiplier: 2, duration_s: 14400 } },
      },
      legacy_bumper: true,
    });
    expect(CONFIG_REGISTRY.daily_reward.schema.safeParse(next).success).toBe(
      true,
    );

    const weeks = store.config_entries.find(
      (d) => d.key === 'daily_reward_weeks',
    )!;
    expect(weeks).toMatchObject({
      version: 1,
      status: 'active',
      migration: 'mf4',
    });
    const parsed = CONFIG_REGISTRY.daily_reward_weeks.schema.parse(
      weeks.payload,
    );
    expect(parsed.launch_start).toBeNull();
    expect(parsed.launch_weeks).toHaveLength(8);
    expect(parsed.launch_weeks[0].day7.item_id).toBe('TRL-021');
    // Same as the API's seed (registry defaults).
    expect(weeks.payload).toEqual(CONFIG_REGISTRY.daily_reward_weeks.defaults);
    expect(
      parsed.launch_weeks.every(
        (w) => w.day5.car_id === null && w.day5.minutes === 30,
      ),
    ).toBe(true);
    expect(parsed.launch_weeks[1].day7.name.en).toBe(
      'Al Buraq Decal (Animated, Epic)',
    );
    expect(parsed.launch_weeks[3].day3.name.en).toBe('Sand Dune Decal (Rare)');
    expect(parsed.launch_weeks[7].day3.name.en).toBe(
      'City Lights Decal (Rare)',
    );
    expect(parsed.weeks).toEqual([]);

    expect(store.daily_reward_claims).toEqual([
      {
        _id: 11,
        weekKey: '2026-10-19',
        dayKey: '2026-10-21',
        isoWeek: '2026-W43',
        launchWeek: 1,
      },
      {
        _id: 12,
        weekKey: '2026-10-26',
        dayKey: '2026-10-26',
        isoWeek: '2026-W44',
        launchWeek: null,
      },
    ]);
    expect(indexes.daily_reward_claims).toEqual(['item.grantKey_1_unique']);
  });

  it('up keeps an anchor that was set as the Launch start', async () => {
    const { db, store } = fakeDb(
      seed({ ...m04, rotation_anchor: '2026-11-02' }),
    );
    await migration.up(db);
    const weeks = store.config_entries.find(
      (d) => d.key === 'daily_reward_weeks',
    )!;
    expect((weeks.payload as { launch_start: string }).launch_start).toBe(
      '2026-11-02',
    );
  });

  it('up twice changes nothing more', async () => {
    const { db, store } = fakeDb(seed());
    await migration.up(db);
    const once = structuredClone(store);
    await migration.up(db);
    expect(store).toEqual(once);
  });

  it('up leaves an existing daily_reward_weeks key alone', async () => {
    const s = seed();
    s.config_entries.push({
      _id: 2,
      key: 'daily_reward_weeks',
      version: 1,
      status: 'active',
      payload: { launch_start: null, launch_weeks: [], weeks: [] } as never,
    });
    const { db, store } = fakeDb(s);
    await migration.up(db);
    expect(
      store.config_entries.filter((d) => d.key === 'daily_reward_weeks'),
    ).toHaveLength(1);
  });

  it('down restores the M04 data', async () => {
    const { db, store, indexes } = fakeDb(seed());
    await migration.up(db);
    await migration.down(db);
    expect(store.config_entries).toEqual([
      expect.objectContaining({
        key: 'daily_reward',
        version: 1,
        status: 'active',
        payload: m04,
      }),
    ]);
    expect(store.daily_reward_claims.map((d) => d.rotationWeek)).toEqual([
      1,
      null,
    ]);
    expect(store.daily_reward_claims.every((d) => !('isoWeek' in d))).toBe(
      true,
    );
    expect(indexes.daily_reward_claims).toEqual([]);
  });
});
