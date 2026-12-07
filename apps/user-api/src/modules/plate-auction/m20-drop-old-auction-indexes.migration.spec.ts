import { PlateAuctionSchema } from './schemas/plate-auction.schema';
import { PlateBidSchema, PlateEscrowSchema } from './schemas/plate-bid.schema';

type Migration = {
  OLD_INDEXES: string[];
  plan(db: unknown): Promise<{ drop: string[] }>;
  up(db: unknown): Promise<void>;
  down(db: unknown): Promise<void>;
};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const migration =
  require('../../../migrations/20261120120000-m20DropOldAuctionIndexes.js') as Migration;

function fakeDb(names: string[] | null) {
  const indexes = new Map<string, string[]>();
  if (names) indexes.set('plate_auctions', [...names]);
  const dropped: string[] = [];
  const db = {
    collection: (name: string) => ({
      listIndexes: () => ({
        toArray: async () => {
          const list = indexes.get(name);
          if (!list)
            throw Object.assign(new Error('ns not found'), {
              codeName: 'NamespaceNotFound',
            });
          return list.map((n) => ({ name: n }));
        },
      }),
      dropIndex: async (indexName: string) => {
        const list = indexes.get(name) ?? [];
        if (!list.includes(indexName))
          throw Object.assign(new Error('index not found'), {
            code: 27,
            codeName: 'IndexNotFound',
          });
        indexes.set(
          name,
          list.filter((n) => n !== indexName),
        );
        dropped.push(indexName);
      },
    }),
  };
  return { db, indexes, dropped };
}

describe('m20DropOldAuctionIndexes migration (Maulik §36.1)', () => {
  const m20 = ['_id_', 'status_1_endsAt_1', 'plateKey_1'];
  let log: jest.SpyInstance;
  beforeEach(() => {
    log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => log.mockRestore());

  it('drops only the old lease indexes listIndexes shows, and keeps the M20 ones', async () => {
    const { db, indexes, dropped } = fakeDb([
      ...m20,
      'plateAssetId_1_seasonId_1',
      'seasonId_1',
    ]);
    expect(await migration.plan(db)).toEqual({
      drop: ['plateAssetId_1_seasonId_1', 'seasonId_1'],
    });
    await migration.up(db);
    expect(dropped).toEqual(['plateAssetId_1_seasonId_1', 'seasonId_1']);
    expect(indexes.get('plate_auctions')).toEqual(m20);
  });

  it('is idempotent: a second run (or a clean DB) drops nothing and does not throw', async () => {
    const { db, dropped } = fakeDb([...m20, 'plateAssetId_1']);
    await migration.up(db);
    await migration.up(db);
    expect(dropped).toEqual(['plateAssetId_1']);
    expect(await migration.plan(db)).toEqual({ drop: [] });
  });

  it('a DB without plate_auctions is not an error', async () => {
    const { db, dropped } = fakeDb(null);
    await expect(migration.up(db)).resolves.toBeUndefined();
    expect(dropped).toEqual([]);
  });

  it('down changes nothing', async () => {
    const { db, indexes } = fakeDb([...m20]);
    await migration.down(db);
    expect(indexes.get('plate_auctions')).toEqual(m20);
  });

  it('no M20 schema declares the old indexes, so boot cannot build them again', () => {
    const fields = [PlateAuctionSchema, PlateBidSchema, PlateEscrowSchema]
      .flatMap((s) => s.indexes())
      .flatMap(([keys]) => Object.keys(keys));
    expect(fields).not.toContain('plateAssetId');
    expect(fields).not.toContain('seasonId');
    for (const s of [PlateAuctionSchema, PlateBidSchema, PlateEscrowSchema]) {
      for (const path of ['plateAssetId', 'seasonId'])
        expect(s.pathType(path)).toBe('adhocOrUndefined');
    }
    expect(migration.OLD_INDEXES).toEqual([
      'plateAssetId_1_seasonId_1',
      'plateAssetId_1',
      'seasonId_1',
    ]);
  });
});
