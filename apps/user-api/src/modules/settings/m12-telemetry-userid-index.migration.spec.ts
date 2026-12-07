import { MatchTelemetrySchema } from '../telemetry/schemas/match-telemetry.schema';

type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261102143000-m12TelemetryUserIdIndex.js') as Migration;

function fakeDb() {
  const indexes = new Map<
    string,
    Array<{ name: string; keys: unknown; options: Record<string, unknown> }>
  >([['match_telemetry', [{ name: '_id_', keys: { _id: 1 }, options: {} }]]]);
  const db = {
    listCollections: ({ name }: { name: string }) => ({
      hasNext: async () => indexes.has(name),
    }),
    collection: (name: string) => ({
      indexes: async () => indexes.get(name) ?? [],
      createIndex: async (keys: unknown, options: { name: string }) => {
        const list = indexes.get(name) ?? [];
        if (list.some((i) => i.name === options.name))
          throw new Error('dup index');
        list.push({ name: options.name, keys, options });
        indexes.set(name, list);
      },
      dropIndex: async (indexName: string) => {
        indexes.set(
          name,
          (indexes.get(name) ?? []).filter((i) => i.name !== indexName),
        );
      },
    }),
  };
  return { db, indexes };
}

describe('m12TelemetryUserIdIndex migration', () => {
  it('creates match_telemetry { userId } once and drops it on down', async () => {
    const { db, indexes } = fakeDb();
    await migration.up(db);
    await migration.up(db);

    expect(indexes.get('match_telemetry')).toEqual([
      expect.objectContaining({ name: '_id_' }),
      { name: 'userId_1', keys: { userId: 1 }, options: { name: 'userId_1' } },
    ]);

    await migration.down(db);
    await migration.down(db);
    expect(indexes.get('match_telemetry')!.map((i) => i.name)).toEqual([
      '_id_',
    ]);
  });

  it('skips a database without the collection', async () => {
    const { db, indexes } = fakeDb();
    indexes.delete('match_telemetry');
    await expect(migration.down(db)).resolves.toBeUndefined();
  });

  it('the schema does not declare it (boot never builds it)', () => {
    const keys = MatchTelemetrySchema.indexes().map(([k]) => k);
    expect(keys).not.toContainEqual({ userId: 1 });
  });
});
