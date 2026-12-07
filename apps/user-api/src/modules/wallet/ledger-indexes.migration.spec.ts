import { DailyCounterSchema } from './schemas/daily-counter.schema';
import { WalletTransactionSchema } from './schemas/wallet-transaction.schema';

type Migration = {
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261019110000-ledgerIndexes.js') as Migration;

function fakeDb() {
  const indexes = new Map<
    string,
    Array<{ name: string; options: Record<string, unknown> }>
  >([['wallet_transactions', [{ name: '_id_', options: {} }]]]);
  const db = {
    listCollections: ({ name }: { name: string }) => ({
      hasNext: async () => indexes.has(name),
    }),
    collection: (name: string) => ({
      indexes: async () => indexes.get(name) ?? [],
      createIndex: async (_keys: unknown, options: { name: string }) => {
        const list = indexes.get(name) ?? [];
        if (list.some((i) => i.name === options.name))
          throw new Error('dup index');
        list.push({ name: options.name, options });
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

describe('ledgerIndexes migration', () => {
  it('creates the ledger and counter indexes once and drops them on down', async () => {
    const { db, indexes } = fakeDb();
    await migration.up(db);
    await migration.up(db);

    expect(indexes.get('wallet_transactions')!.map((i) => i.name)).toEqual([
      '_id_',
      'userId_1_currency_1__id_-1',
    ]);
    expect(indexes.get('daily_counters')!.map((i) => i.name)).toEqual([
      'key_1_userId_1_dayKey_1_unique',
      'createdAt_1_ttl',
    ]);

    await migration.down(db);
    expect(indexes.get('wallet_transactions')!.map((i) => i.name)).toEqual([
      '_id_',
    ]);
    expect(indexes.get('daily_counters')).toEqual([]);
  });

  it('matches the indexes declared on the schemas', () => {
    const names = (schema: typeof DailyCounterSchema) =>
      schema.indexes().map(([, options]) => options?.name);
    expect(names(WalletTransactionSchema)).toContain(
      'userId_1_currency_1__id_-1',
    );
    expect(names(DailyCounterSchema)).toEqual([
      'key_1_userId_1_dayKey_1_unique',
      'createdAt_1_ttl',
    ]);
  });
});
