import { CONFIG_REGISTRY } from './keys/registry';
import { SEASON_CALENDAR_DEFAULTS } from './keys/season-calendar.schema';
import { upgradeStored } from './config.service';

type Doc = Record<string, unknown> & { _id?: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261021105957-m03SeasonCalendarRankKey.js') as Migration;
/** BF19 later moves the M03 list to the 2026-11-26 launch dates. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bf19 =
  require('../../../migrations/20261126120000-bf19LaunchCalendar.js') as {
    upgrades: { season_calendar(p: unknown): unknown };
  };

const SOFT_RESET = {
  sultan_x: { rank: 'ameer', sub_tier: 3, xp: 750 },
  malik: { rank: 'fursan', sub_tier: 3, xp: 565 },
  ameer: { rank: 'saqr', sub_tier: 3, xp: 375 },
  fursan: { rank: 'saqr', sub_tier: 2, xp: 250 },
  saqr: { rank: 'saqr', sub_tier: 1, xp: 125 },
  salik: { rank: 'salik', sub_tier: null, xp: 0 },
};

/** In-memory `config_entries` with the unique active-per-key rule. */
function fakeDb(seed: Doc[]) {
  const docs = seed.map((d) => structuredClone(d));
  let nextId = 100;
  const matches = (doc: Doc, filter: Record<string, unknown>) =>
    Object.entries(filter).every(([k, v]) => doc[k] === v);
  const coll = {
    findOne: async (filter: Record<string, unknown>) =>
      docs.find((d) => matches(d, filter)) ?? null,
    find: (filter: Record<string, unknown>) => ({
      sort: () => ({
        limit: () => ({
          toArray: async () =>
            docs
              .filter((d) => matches(d, filter))
              .sort((a, b) => Number(b.version) - Number(a.version))
              .slice(0, 1),
        }),
      }),
    }),
    insertOne: async (doc: Doc) => {
      docs.push({ ...doc, _id: nextId++ });
    },
    updateOne: async (
      filter: Record<string, unknown>,
      update: { $set: Record<string, unknown> },
    ) => {
      const doc = docs.find((d) => matches(d, filter));
      if (doc) Object.assign(doc, update.$set);
      const keys = docs.filter((d) => d.status === 'active').map((d) => d.key);
      if (new Set(keys).size !== keys.length) {
        throw new Error('duplicate key: two active versions of one key');
      }
    },
    deleteOne: async (filter: Record<string, unknown>) => {
      const at = docs.findIndex((d) => matches(d, filter));
      if (at >= 0) docs.splice(at, 1);
    },
  };
  return { db: { collection: () => coll }, docs };
}

const seeded = (): Doc[] => [
  {
    _id: 1,
    key: 'season_calendar',
    version: 1,
    status: 'active',
    payload: { first_month_key: null },
  },
  {
    _id: 2,
    key: 'rank',
    version: 1,
    status: 'retired',
    payload: { streak_scope: 'season', soft_reset: SOFT_RESET },
  },
  {
    _id: 3,
    key: 'rank',
    version: 2,
    status: 'active',
    payload: { streak_scope: 'season', soft_reset: SOFT_RESET },
  },
  { _id: 4, key: 'lobby', version: 1, status: 'active', payload: {} },
];

const active = (docs: Doc[], key: string) =>
  docs.filter((d) => d.key === key && d.status === 'active');

describe('20261021105957-m03SeasonCalendarRankKey migration', () => {
  it('activates the season list and streak scope session as new versions', async () => {
    const { db, docs } = fakeDb(seeded());
    await migration.up(db);

    const [calendar] = active(docs, 'season_calendar');
    expect(calendar).toMatchObject({ version: 2, previousVersion: 1 });
    expect(calendar.payload).toEqual({
      seasons: [
        { id: 1, start: '2026-12', months: 1, passes: 1 },
        { id: 2, start: '2027-01', months: 2, passes: 2 },
      ],
    });
    expect(bf19.upgrades.season_calendar(calendar.payload)).toEqual(
      SEASON_CALENDAR_DEFAULTS,
    );
    expect(
      CONFIG_REGISTRY.season_calendar.schema.safeParse(calendar.payload)
        .success,
    ).toBe(true);

    const [rank] = active(docs, 'rank');
    expect(rank).toMatchObject({ version: 3, previousVersion: 2 });
    expect(rank.payload).toEqual({
      streak_scope: 'session',
      soft_reset: SOFT_RESET,
    });
    // BF34b NEW-10: the stored `xp` table reads as carry % (upgradeStoredRank).
    expect(
      CONFIG_REGISTRY.rank.schema.safeParse(upgradeStored('rank', rank.payload))
        .success,
    ).toBe(true);

    expect(docs.find((d) => d._id === 1)?.status).toBe('retired');
    expect(docs.find((d) => d._id === 3)?.status).toBe('retired');
    expect(active(docs, 'lobby')).toHaveLength(1);
  });

  it('is idempotent and down re-activates the retired versions', async () => {
    const { db, docs } = fakeDb(seeded());
    await migration.up(db);
    await migration.up(db);
    expect(docs).toHaveLength(6);

    await migration.down(db);
    await migration.down(db);
    expect(docs).toHaveLength(4);
    expect(active(docs, 'season_calendar')[0]._id).toBe(1);
    expect(active(docs, 'rank')[0]._id).toBe(3);
  });

  it('leaves keys with no entry to the registry seed', async () => {
    const { db, docs } = fakeDb([]);
    await migration.up(db);
    expect(docs).toHaveLength(0);
  });
});
