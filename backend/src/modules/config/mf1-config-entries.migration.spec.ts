import { CONFIG_REGISTRY } from './keys/registry';

type Doc = Record<string, unknown> & { _id?: number };
type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261022065035-mf1ConfigLobbyMaintenance.js') as Migration;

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

const msg = { en: 'Back soon', ar: 'نعود قريبا' };
const queued = {
  auto_enabled: true,
  custom_enabled: true,
  queue_timeout_s: null,
  mmr_band: null,
  new_player_pool_matches: 10,
  when_off: 'locked',
  message: null,
};
const later = {
  auto_enabled: false,
  custom_enabled: false,
  queue_timeout_s: 60,
  when_off: 'locked',
  message: msg,
};
/** The `lobby` payload before MF1: one global wait, per-mode queue timeouts. */
const OLD_LOBBY = {
  modes: {
    training: { enabled: true, when_off: 'locked', message: null },
    drift_club: {
      auto_enabled: true,
      custom_enabled: false,
      when_off: 'hidden',
      message: null,
    },
    drift_duel: queued,
    elimination: { ...queued, auto_enabled: false },
    royal_chase: { ...later, ranked_enabled: false },
    dhc_mini: { ...later, ranked_enabled: false },
    dhc_long: later,
  },
  club: { room_size: 8, challenge_s: 60, roam_s: 120, max_shards: null },
  bot_fill_wait_s: 45,
};
const OLD_MAINTENANCE = {
  scheduled: {
    id: '01JAAAAAAAAAAAAAAAAAAAAAAA',
    start_at: '2026-11-01T22:00:00.000Z',
    eta: null,
    message: msg,
  },
  emergency: null,
};

const seeded = (): Doc[] => [
  { _id: 1, key: 'lobby', version: 3, status: 'active', payload: OLD_LOBBY },
  {
    _id: 2,
    key: 'maintenance',
    version: 1,
    status: 'retired',
    payload: { scheduled: null, emergency: null },
  },
  {
    _id: 3,
    key: 'maintenance',
    version: 2,
    status: 'active',
    payload: OLD_MAINTENANCE,
  },
];

const active = (docs: Doc[], key: string) =>
  docs.find((d) => d.key === key && d.status === 'active')!;

describe('migration 20261022065035 mf1ConfigLobbyMaintenance', () => {
  it('moves the global bot-fill wait into each queued mode and drops queue_timeout_s', async () => {
    const { db, docs } = fakeDb(seeded());
    await migration.up(db);

    const lobby = active(docs, 'lobby');
    expect(lobby.version).toBe(4);
    const parsed = CONFIG_REGISTRY.lobby.schema.safeParse(lobby.payload);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    for (const mode of [
      'drift_duel',
      'elimination',
      'royal_chase',
      'dhc_mini',
      'dhc_long',
    ] as const) {
      expect(parsed.data.modes[mode].bot_fill_wait_s).toBe(45);
    }
    // Everything else carries over.
    expect(parsed.data.modes.elimination.auto_enabled).toBe(false);
    expect(parsed.data.modes.drift_club.when_off).toBe('hidden');
    expect(parsed.data.modes.dhc_long.message).toEqual(msg);
  });

  it('adds banner_lead_s = null to maintenance and keeps the window (read as 1 hour since BF80)', async () => {
    const { db, docs } = fakeDb(seeded());
    await migration.up(db);
    const m = active(docs, 'maintenance');
    expect(m.version).toBe(3);
    const parsed = CONFIG_REGISTRY.maintenance.schema.safeParse(m.payload);
    expect(m.payload.banner_lead_s).toBeNull(); // stored as the migration wrote it
    expect(parsed.success && parsed.data).toEqual({
      ...OLD_MAINTENANCE,
      banner_lead_s: 3_600, // BF80: a saved null loads as 1 hour
    });
  });

  it('is idempotent and down restores the previous versions', async () => {
    const { db, docs } = fakeDb(seeded());
    await migration.up(db);
    await migration.up(db);
    expect(docs.filter((d) => d.key === 'lobby')).toHaveLength(2);
    expect(docs.filter((d) => d.key === 'maintenance')).toHaveLength(3);

    await migration.down(db);
    expect(active(docs, 'lobby').version).toBe(3);
    expect(active(docs, 'maintenance').version).toBe(2);
    expect(docs).toHaveLength(3);
  });

  it('leaves a key with no entry alone (seeded from the registry on boot)', async () => {
    const { db, docs } = fakeDb([]);
    await migration.up(db);
    expect(docs).toHaveLength(0);
  });
});
