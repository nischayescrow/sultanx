import { AssetType } from '../assetData/schemas/assetData.schema';
import { catalogItem } from '../catalog/catalog.data';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { StoreGrantService } from '../store/purchase/store-grant.service';

/**
 * BF70 · TC-304 / 303: owning a photo pack means owning its photos, however
 * the pack came (store, reward) and for owners from before (migration
 * 20261217120000-bf70PhotoPackPhotos).
 */
type Row = { assetId: number; source?: string; [k: string]: unknown };
type Doc = {
  _id: string;
  eqpAvatar: number;
  ownAvatars: Row[];
  bf70?: { pack: number };
};
const ids = (d: Doc) => d.ownAvatars.map((r) => r.assetId);

describe('a photo pack brings its photos', () => {
  it('store purchase: the pack and its 6 photos, source store; the order names the pack', async () => {
    const pushed: [string, Row][] = [];
    const svc = new StoreGrantService(
      {
        ownedSnapshot: () => Promise.resolve({}),
        pushOwnedIfAbsent: (_u: string, field: string, row: Row) => {
          pushed.push([field, row]);
          return Promise.resolve(true);
        },
      } as never,
      {} as never,
      {} as never,
    );
    const at = new Date('2026-12-17T12:00:00Z');
    const granted = await svc.grant('u', catalogItem('PHO-002')!, at, null);
    expect(pushed.map(([f, r]) => [f, r.assetId, r.source])).toEqual(
      [1002, 6, 7, 8, 9, 10, 11].map((id) => ['ownAvatars', id, 'store']),
    );
    expect(granted.map((g) => g.itemCode)).toEqual(['PHO-002']);

    pushed.length = 0;
    await svc.grant('u', catalogItem('PFR-001')!, at, null);
    expect(pushed).toHaveLength(1);
  });

  it('reward: the photos not owned yet, then the pack; a single photo stays single', async () => {
    const owned = new Set([2]);
    const given: number[] = [];
    const svc = Object.create(
      GameDataTrxnService.prototype,
    ) as GameDataTrxnService;
    Object.assign(svc, {
      playerInvService: {
        findByUserIdMongoDoc: () => Promise.resolve({ _id: 'i' }),
        // BF71: one owned row at a time, safe to repeat (false = owned already).
        giveOwned: (_u: string, field: string, assetId: number) => {
          expect(field).toBe('ownAvatars');
          if (owned.has(assetId)) return Promise.resolve(false);
          owned.add(assetId);
          given.push(assetId);
          return Promise.resolve(true);
        },
        refreshCaches: () => Promise.resolve(),
      },
      carConfigService: { refreshUserCache: () => Promise.resolve() },
    });
    const grant = (assetId: number) =>
      svc.grantInventoryCredits([
        {
          userId: 'u',
          assetType: AssetType.PHOTO,
          assetId,
          quantity: 1,
          grantSource: 'daily',
        } as never,
      ]);
    await grant(1001);
    expect(given).toEqual([0, 1, 3, 4, 5, 1001]);
    given.length = 0;
    await grant(1006);
    expect(given).toEqual([1006]);
  });
});

describe('BF70 migration: owners of a pack get its photos', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const m =
    require('../../../migrations/20261217120000-bf70PhotoPackPhotos.js') as {
      up(db: unknown): Promise<void>;
      down(db: unknown): Promise<void>;
    };

  /** Only the filters and updates this migration uses. */
  const db = (docs: Doc[]) => {
    const has = (d: Doc, f: Record<string, unknown>) =>
      Object.entries(f).every(([k, v]) => {
        if (k === '_id') return d._id === v;
        if (k === 'eqpAvatar') return d.eqpAvatar === v;
        if (k === 'bf70') return d.bf70 !== undefined;
        if (k === 'bf70.pack') return d.bf70?.pack === v;
        if (k === 'ownAvatars.bf70') return d.ownAvatars.some((r) => r.bf70);
        if (k !== 'ownAvatars.assetId') throw new Error(`filter ${k}`);
        const ne = (v as { $ne?: number })?.$ne;
        return ne === undefined
          ? ids(d).includes(v as number)
          : !ids(d).includes(ne);
      });
    const write = (d: Doc, u: Record<string, Record<string, unknown>>) => {
      if (u.$push) d.ownAvatars.push(u.$push.ownAvatars as Row);
      if (u.$pull) d.ownAvatars = d.ownAvatars.filter((r) => !r.bf70);
      if (u.$unset) delete d.bf70;
      if (u.$set && 'eqpAvatar' in u.$set)
        d.eqpAvatar = u.$set.eqpAvatar as number;
      if (u.$set && 'bf70.pack' in u.$set)
        d.bf70 = { pack: u.$set['bf70.pack'] as number };
    };
    return {
      collection: () => ({
        find: (f: Record<string, unknown>) =>
          structuredClone(docs.filter((d) => has(d, f))),
        updateOne: (f: Record<string, unknown>, u: never) => {
          const d = docs.find((x) => has(x, f));
          if (d) write(d, u);
        },
        updateMany: (f: Record<string, unknown>, u: never) => {
          for (const d of docs.filter((x) => has(x, f))) write(d, u);
        },
      }),
    };
  };

  it('adds the photos once, with the pack source and date; an equipped pack becomes its first photo; down restores', async () => {
    const bought = new Date('2026-12-10T00:00:00Z');
    const docs: Doc[] = [
      {
        _id: 'a',
        eqpAvatar: 1001,
        ownAvatars: [
          { assetId: 901 },
          { assetId: 1001, source: 'store', acquiredAt: bought },
        ],
      },
      {
        _id: 'b',
        eqpAvatar: 901,
        ownAvatars: [
          { assetId: 901 },
          { assetId: 13 },
          { assetId: 1003, source: 'qa' },
        ],
      },
      { _id: 'c', eqpAvatar: 901, ownAvatars: [{ assetId: 901 }] },
    ];
    const before = structuredClone(docs);
    await m.up(db(docs));
    await m.up(db(docs));
    const [a, b, c] = docs;
    expect(ids(a)).toEqual([901, 1001, 0, 1, 2, 3, 4, 5]);
    expect(a.ownAvatars[2]).toMatchObject({
      source: 'store',
      acquiredAt: bought,
    });
    expect(a.eqpAvatar).toBe(0);
    // Royal Pack owners keep the pack and get the 4 photos that exist
    expect(ids(b)).toEqual([901, 13, 1003, 12, 14, 15]);
    expect(b.eqpAvatar).toBe(901);
    expect(ids(c)).toEqual([901]);

    await m.down(db(docs));
    expect(docs).toEqual(before);
  });
});

describe('BF70 migration: photo pack texts (Ashish §99)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const m =
    require('../../../migrations/20261218120000-bf70PhotoPackTexts.js') as {
      TEXTS: { code: string; from: string; to: string }[];
      up(db: unknown): Promise<void>;
      down(db: unknown): Promise<void>;
    };
  type Row = { code: string; en: string };
  const db = (rows: Row[]) => ({
    collection: (name: string) => {
      expect(name).toBe('assetData');
      return {
        updateMany: (
          f: Record<string, string>,
          u: { $set: Record<string, unknown> },
        ) => {
          for (const r of rows) {
            if (
              r.code === f['metaData.itemCode'] &&
              r.en === f['description.en']
            ) {
              r.en = u.$set['description.en'] as string;
            }
          }
          return Promise.resolve();
        },
      };
    },
  });

  it('the catalog has the GDD texts; only the old seed text changes; twice = once; down undoes it', async () => {
    expect(
      m.TEXTS.map((t) => [t.code, catalogItem(t.code)!.description]),
    ).toEqual([
      ['PHO-001', 'Six desert-dawn portraits for your profile.'],
      ['PHO-002', 'Six trackside shots from the drift life.'],
      ['PHO-003', 'Six palace portraits fit for a Sultan.'],
    ]);
    const rows: Row[] = [
      { code: 'PHO-001', en: m.TEXTS[0].from },
      { code: 'PHO-002', en: 'Written by live ops' },
      { code: 'PHO-003', en: m.TEXTS[2].from },
      { code: 'PFR-001', en: m.TEXTS[0].from },
    ];
    const before = rows.map((r) => r.en);
    await m.up(db(rows));
    const after = [
      m.TEXTS[0].to,
      'Written by live ops',
      m.TEXTS[2].to,
      before[3],
    ];
    expect(rows.map((r) => r.en)).toEqual(after);
    await m.up(db(rows));
    expect(rows.map((r) => r.en)).toEqual(after);
    await m.down(db(rows));
    expect(rows.map((r) => r.en)).toEqual(before);
  });
});
