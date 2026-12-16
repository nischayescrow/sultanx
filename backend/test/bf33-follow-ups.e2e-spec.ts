/**
 * BF33 · PC-1 follow-ups from Ashish §56–§63 on the full app and the
 * development Mongo / Redis:
 * 1. Drop schedule (§57 #1; Content Plan › Year-1 Drop Calendar; Store
 *    Catalog CAR-005 Release 07 Jan 2027): the migration
 *    `bf33StoreDrop02Jan7` applied in memory to a fixed pre-BF33 config
 *    (STORE_DEFAULTS with Drop 02 on 14 Jan; nothing read or written); the Store front shows Drop 01 (soft launch, Fri
 *    1 Jan) ending Thu 7 Jan 8 PM GST, then Drop 02 Stallion Gold.
 * 2. Archived → Live only through a Re-Drop (§56 #3; Store Design #13):
 *    ADM-15b refuses a direct relist (400 CATALOG_REDROP_ONLY); the same
 *    move passes while a Re-Drop that lists the item is open.
 * (3. The inside-90 s settle is in `g01-match-settle`.)
 *
 * The store clock runs on a 2027 day in this process only
 * (`STORE_TIME_OFFSET_DAYS`) and the `store` config is stubbed (no config
 * write). Afterwards the UGL-005 `catalog_items` row and its assetData row
 * are put back byte for byte, the run's store rows and the guests removed.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand bf33-follow-ups
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { StoreRowsGuard } from './utils/store-rows-guard';
import { RemoteConfigService } from '../src/modules/config/config.service';
import {
  STORE_DEFAULTS,
  storeSchema,
  type StoreConfig,
} from '../src/modules/config/keys/store.schema';
import { CatalogLiveService } from '../src/modules/catalog/catalog-live.service';

/* eslint-disable @typescript-eslint/no-require-imports */
const migration =
  require('../migrations/20261128120000-bf33StoreDrop02Jan7.js') as {
    upgrade: (payload: unknown) => {
      next: StoreConfig | null;
      why?: string;
      change?: { drop: string; car: string; from: string; to: string };
    };
  };

const DAY = 86_400_000;
const LIVE_OPS = 2;
const ITEM = 'UGL-005';
const ITEM_REF = { assetType: 'neon_underglow', assetId: 4 };
const DROP_02_AT = '2027-01-07T16:00:00.000Z'; // Thu 7 Jan 8 PM GST

describe('BF33 follow-ups: Drop 02 on 7 Jan + Re-Drop-only relist (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let cap: GuestSession;
  let ops: GuestSession;
  const started = new Date();
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  let storeCfg: StoreConfig = STORE_DEFAULTS;
  let itemRowBefore: Record<string, unknown> | null = null;
  let catalogRowBefore: Record<string, unknown> | null = null;

  const setDay = (at: Date) => {
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (at.getTime() - Date.now()) / DAY,
    );
  };
  const get = (s: GuestSession, url: string) =>
    request(h.server).get(url).set(h.authHeader(s.accessToken));
  const patch = (s: GuestSession, url: string, body: object) =>
    request(h.server).patch(url).set(h.authHeader(s.accessToken)).send(body);
  const rev = async () =>
    (await get(ops, `/catalog/admin/items/${ITEM}`)).body.data.rev as number;

  beforeAll(async () => {
    h = await createE2eHarness();
    storeGuard = new StoreRowsGuard(h.connection);
    await storeGuard.snapshot();
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config);
    restore.push(
      jest
        .spyOn(config, 'get')
        .mockImplementation(((k: string) =>
          k === 'store'
            ? Promise.resolve(storeCfg)
            : real(k as never)) as never),
    );
    itemRowBefore = await h.connection
      .collection('assetData')
      .findOne(ITEM_REF);
    catalogRowBefore = await h.connection
      .collection('catalog_items')
      .findOne({ code: ITEM });
    cap = await h.auth('bf33-captain');
    ops = await h.auth('bf33-liveops');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(ops.mongoId) },
        { $set: { role: LIVE_OPS } },
      );
  }, 240000);

  afterAll(async () => {
    restore.forEach((s) => s.mockRestore());
    if (prevOffset === undefined) delete process.env.STORE_TIME_OFFSET_DAYS;
    else process.env.STORE_TIME_OFFSET_DAYS = prevOffset;
    if (!h) return;
    // Also when beforeAll or a test failed; does nothing without a snapshot.
    await storeGuard
      ?.restore()
      .catch((err: unknown) => console.error('store rows NOT restored', err));
    const db = h.connection;
    try {
      await db.collection('catalog_items').deleteMany({ code: ITEM });
      if (catalogRowBefore) {
        await db.collection('catalog_items').insertOne(catalogRowBefore);
      }
      await db.collection('catalog_price_changes').deleteMany({
        code: ITEM,
        createdAt: { $gte: started },
      });
      if (itemRowBefore) {
        await db
          .collection('assetData')
          .replaceOne(
            { _id: itemRowBefore._id as Types.ObjectId },
            itemRowBefore,
          );
        await h.redis.del(
          `assetData:type:${ITEM_REF.assetType}:${ITEM_REF.assetId}`,
        );
        await h.redis.del(`assetData:${String(itemRowBefore._id)}`);
      }
      const ids = [cap, ops]
        .filter(Boolean)
        .map((s) => new Types.ObjectId(s.mongoId));
      await Promise.all([
        ...[
          'store_orders',
          'store_players',
          'store_votes',
          'store_rentals',
        ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
      ]);
      await h.app.get(CatalogLiveService).changed();
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  describe('1 · Drop schedule: Drop 01 (Fri 1 Jan) → Drop 02 Stallion Gold (Thu 7 Jan)', () => {
    beforeAll(() => {
      // BF68 test fix: a fixed input, not the live dev payload (its drops were
      // all set to 12 Nov for testing). The config as it was before BF33: the
      // defaults with DROP-02 (CAR-005) still on 14 Jan. The migration must
      // move it to 7 Jan 8 PM GST, and a second run must change nothing.
      const before: StoreConfig = {
        ...STORE_DEFAULTS,
        drops: STORE_DEFAULTS.drops.map((d) =>
          d.id === 'DROP-02' ? { ...d, at: '2027-01-14T16:00:00.000Z' } : d,
        ),
      };
      const res = migration.upgrade(before);
      const next = res.next as StoreConfig;
      expect(res.change).toEqual({
        drop: 'DROP-02',
        car: 'CAR-005',
        from: '2027-01-14T16:00:00.000Z',
        to: DROP_02_AT,
      });
      expect(storeSchema.safeParse(next).success).toBe(true);
      expect(migration.upgrade(next).next).toBeNull();
      // ... and the defaults already hold the dates this block expects.
      expect(
        STORE_DEFAULTS.drops
          .filter((d) => d.id === 'DROP-01' || d.id === 'DROP-02')
          .map((d) => [d.id, d.at]),
      ).toEqual([
        ['DROP-01', '2026-12-31T21:00:00.000Z'],
        ['DROP-02', DROP_02_AT],
      ]);
      storeCfg = {
        ...next,
        daily_deal: { ...next.daily_deal, enabled: false },
        sales: [],
      };
    });

    it('Tue 5 Jan: Drop 01 is live and ends when Drop 02 opens (Thu 7 Jan 8 PM GST)', async () => {
      setDay(new Date('2027-01-05T12:00:00.000Z'));
      const res = await get(cap, '/store/front');
      expect(res.status).toBe(200);
      const { drop, footer } = res.body.data;
      expect(drop).toMatchObject({
        id: 'DROP-01',
        opensAt: '2026-12-31T21:00:00.000Z',
        endsAt: DROP_02_AT,
      });
      expect(footer.nextDrop).toMatchObject({
        at: DROP_02_AT,
        carCode: 'CAR-005',
      });
    });

    it('Thu 7 Jan 8 PM GST: Drop 02 Stallion Gold (CAR-005, Legendary 6,000 RG) for 7 days', async () => {
      setDay(new Date('2027-01-07T16:05:00.000Z'));
      const res = await get(cap, '/store/front');
      expect(res.status).toBe(200);
      const { drop } = res.body.data;
      expect(drop).toMatchObject({
        id: 'DROP-02',
        name: 'Stallion Gold',
        opensAt: DROP_02_AT,
        endsAt: '2027-01-14T16:00:00.000Z',
      });
      if (drop.car) {
        expect(drop.car).toMatchObject({ itemCode: 'CAR-005', priceRg: 6000 });
      }
    });
  });

  describe('2 · ADM-15b: Archived → Live only through a Re-Drop (Store Design #13)', () => {
    // RD-2027-03: 3rd Thursday of March 2027, 8 PM GST.
    const RD = {
      id: 'RD-2027-03',
      name: 'BF33 Re-Drop',
      at: '2027-03-18T16:00:00.000Z',
      items: [ITEM, 'RIM-003', 'DEC-006'],
    };

    beforeAll(() => {
      storeCfg = {
        ...STORE_DEFAULTS,
        daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
        sales: [],
        redrops: [],
      };
      setDay(new Date('2027-03-10T08:00:00.000Z'));
    });

    it('archive, then a direct relist is refused with CATALOG_REDROP_ONLY; the item stays Archived', async () => {
      const arch = await patch(ops, `/catalog/admin/items/${ITEM}`, {
        rev: await rev(),
        lifecycle: 'archived',
      });
      expect(arch.status).toBe(200);
      expect(arch.body.data.lifecycle).toBe('archived');

      const res = await patch(ops, `/catalog/admin/items/${ITEM}`, {
        rev: await rev(),
        lifecycle: 'live',
      });
      expect(res.status).toBe(400);
      expect(res.body.code ?? res.body.data?.code).toBe('CATALOG_REDROP_ONLY');
      expect(JSON.stringify(res.body)).toMatch(/only through a Re-Drop/);
      const d = (await get(ops, `/catalog/admin/items/${ITEM}`)).body.data;
      expect(d.lifecycle).toBe('archived');
      expect(d.relist).toEqual({ allowed: false, redrop: null });
    });

    it('listed in a Re-Drop not open yet: still refused, ADM-15b shows when it opens', async () => {
      storeCfg = { ...storeCfg, redrops: [RD] };
      const res = await patch(ops, `/catalog/admin/items/${ITEM}`, {
        rev: await rev(),
        lifecycle: 'live',
      });
      expect(res.status).toBe(400);
      const d = (await get(ops, `/catalog/admin/items/${ITEM}`)).body.data;
      expect(d.relist).toEqual({
        allowed: false,
        redrop: { id: RD.id, name: RD.name, at: RD.at, open: false },
      });
    });

    it('Re-Drop open (Thu 18 Mar 8 PM GST): the relist passes and the item is Live again', async () => {
      setDay(new Date('2027-03-18T16:10:00.000Z'));
      expect(
        (await get(ops, `/catalog/admin/items/${ITEM}`)).body.data.relist
          .allowed,
      ).toBe(true);
      const res = await patch(ops, `/catalog/admin/items/${ITEM}`, {
        rev: await rev(),
        lifecycle: 'live',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.lifecycle).toBe('live');
      expect(res.body.data.relist).toBeNull();
    });
  });
});
