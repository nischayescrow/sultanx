/**
 * M26c · ADM-15 Item catalog / 15b Item editor / 15c Price change sign-off on
 * the full app and the development Mongo / Redis (Lobby Config #11 + #31,
 * Store Catalog #11 + #12, Server & Backend #11):
 * - roles: Live Ops edits, Bilkesh (LEAD) signs off, Design reads only,
 *   MARKETING and players 403;
 * - a new item takes the next free id; a price outside its band is refused;
 *   a Draft is never served nor sold; it is archived, never deleted;
 * - a price change on a Live item waits: the requester and Live Ops can't
 *   sign it; Bilkesh's sign-off applies it, the store card shows the new
 *   price and an open STO-11 with the old version gets 409 PRICE_CHANGED;
 * - a live sale on the item holds an approved change until the sale ends;
 * - ADM-15 Defaults: the `starter` config reads `default_photo` /
 *   `default_frame`; Live Ops validates the final art (nothing written).
 *
 * The store clock runs on a 2027 day in this process only
 * (`STORE_TIME_OFFSET_DAYS`) and the `store` config is stubbed (no config
 * write). Afterwards every `catalog_items` / `catalog_price_changes` row of
 * the run, the new item's assetData row and the UGL-005 assetData row (put
 * back byte for byte) are restored, and the guests removed. Other servers on
 * dev never see the run (they don't read `catalog_items`).
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand m26c-catalog-admin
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
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { priceVersion } from '../src/modules/store/front/price-version';
import { CatalogAdminService } from '../src/modules/catalog-admin/catalog-admin.service';
import { CatalogLiveService } from '../src/modules/catalog/catalog-live.service';

const DAY = 86_400_000;
const ROLE = {
  ADMIN: 1,
  LIVE_OPS: 2,
  DESIGN: 3,
  MARKETING: 4,
  LEAD: 6,
} as const;
type RoleName = keyof typeof ROLE;

/** No deal on UGL-005 that day unless the test turns the sale on (as BF12). */
const SALE_DAY = new Date('2027-03-25T08:00:00.000Z');
const ITEM = 'UGL-005';
const ITEM_REF = { assetType: 'neon_underglow', assetId: 4 };

describe('M26c live item catalog: ADM-15 / 15b / 15c (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let cap: GuestSession;
  const staff = {} as Record<RoleName, GuestSession>;
  const started = new Date();
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const touched = new Set<string>([ITEM]);
  let itemRowBefore: Record<string, unknown> | null = null;
  let rowsBefore: Record<string, unknown>[] = [];
  let newRef: { assetType: string; assetId: number } | null = null;

  const NO_DEALS: typeof STORE_DEFAULTS = {
    ...STORE_DEFAULTS,
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
    sales: [],
  };
  const ON_SALE: typeof STORE_DEFAULTS = {
    ...NO_DEALS,
    sales: [
      {
        id: 'SAL-97',
        name: 'M26c Sale',
        starts_at: '2027-03-24T00:00:00.000Z',
        ends_at: '2027-03-27T00:00:00.000Z',
        items: [{ item: ITEM, pct: 30 }],
      },
    ],
  };
  let storeCfg = NO_DEALS;
  const setDay = (at: Date) => {
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (at.getTime() - Date.now()) / DAY,
    );
  };

  const as = (who: RoleName | 'PLAYER') =>
    h.authHeader(who === 'PLAYER' ? cap.accessToken : staff[who].accessToken);
  const get = (who: RoleName | 'PLAYER', url: string) =>
    request(h.server).get(url).set(as(who));
  const post = (who: RoleName | 'PLAYER', url: string, body: object = {}) =>
    request(h.server).post(url).set(as(who)).send(body);
  const patch = (who: RoleName | 'PLAYER', url: string, body: object) =>
    request(h.server).patch(url).set(as(who)).send(body);
  const rev = async (code: string) =>
    (await get('LIVE_OPS', `/catalog/admin/items/${code}`)).body.data
      .rev as number;

  /** Dev sign-ups own most store items: drop them (as M17 / BF12). */
  const unown = async (s: GuestSession) => {
    const pull: Record<string, unknown> = {};
    for (const item of STORE_ITEMS) {
      if (item.type === AssetType.CAR_SKIN || item.type === AssetType.STICKER)
        continue;
      const field = FIELD_BY_TYPE.get(item.type!);
      if (!field) continue;
      const ids =
        (pull[field.own] as { assetId: { $in: number[] } } | undefined)?.assetId
          .$in ?? [];
      pull[field.own] = { assetId: { $in: [...ids, item.assetId!] } };
    }
    await h.connection
      .collection('player-inventory')
      .updateOne(
        { userId: new Types.ObjectId(s.mongoId) },
        { $pull: pull as never },
      );
    await h.redis.del(`playerInventoryData:user:mongo:${s.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${s.mongoId}`);
  };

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
    setDay(SALE_DAY);
    itemRowBefore = await h.connection
      .collection('assetData')
      .findOne(ITEM_REF);
    rowsBefore = await h.connection
      .collection('catalog_items')
      .find({})
      .toArray();
    cap = await h.auth('m26c-captain');
    await unown(cap);
    for (const name of Object.keys(ROLE) as RoleName[]) {
      const s = await h.auth(`m26c-${name.toLowerCase()}`);
      await h.connection
        .collection('users')
        .updateOne(
          { _id: new Types.ObjectId(s.mongoId) },
          { $set: { role: ROLE[name] } },
        );
      staff[name] = s;
    }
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
      const codes = [...touched];
      await db.collection('catalog_items').deleteMany({ code: { $in: codes } });
      for (const row of rowsBefore) {
        if (codes.includes(row.code as string)) {
          await db.collection('catalog_items').insertOne(row);
        }
      }
      await db.collection('catalog_price_changes').deleteMany({
        code: { $in: codes },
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
      if (newRef) {
        const row = await db.collection('assetData').findOne(newRef);
        if (row && (row.metaData as { itemCode?: string })?.itemCode) {
          await db.collection('assetData').deleteOne({ _id: row._id });
          await h.redis.del(
            `assetData:type:${newRef.assetType}:${newRef.assetId}`,
          );
          await h.redis.del(`assetData:${String(row._id)}`);
        }
      }
      const ids = [cap, ...Object.values(staff)]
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

  describe('roles', () => {
    it('players and MARKETING get 403; no token 401', async () => {
      expect((await get('PLAYER', '/catalog/admin/items')).status).toBe(403);
      expect((await get('MARKETING', '/catalog/admin/items')).status).toBe(403);
      expect((await request(h.server).get('/catalog/admin/items')).status).toBe(
        401,
      );
    });

    it('Design reads, but adds and edits nothing', async () => {
      expect(
        (await get('DESIGN', '/catalog/admin/items?tab=Cars')).status,
      ).toBe(200);
      const res = await post('DESIGN', '/catalog/admin/items', {
        prefix: 'TRL',
        name: 'X',
        rarity: 'common',
        priceRc: 600,
      });
      expect(res.status).toBe(403);
    });
  });

  it('ADM-15 list: tabs, lifecycle, notes (store clock on 25 Mar 2027)', async () => {
    const res = await get(
      'LIVE_OPS',
      '/catalog/admin/items?tab=Cars&limit=500',
    );
    expect(res.status).toBe(200);
    const rows = new Map(
      (res.body.data as { code: string }[]).map((r) => [r.code, r]),
    );
    expect(rows.get('CAR-004')).toMatchObject({
      lifecycle: 'live',
      scope: 'all',
    });
    expect(rows.get('CAR-001')).toMatchObject({
      note: 'Starter',
      scope: 'none',
    });
    expect(rows.get('CAR-M01')).toMatchObject({ scope: 'text' });
  });

  it('a new item: next free id, band refused, Draft never served, archived (never deleted)', async () => {
    const next = await get('LIVE_OPS', '/catalog/admin/next-id?prefix=TRL');
    expect(next.status).toBe(200);
    const code = next.body.data.code as string;
    touched.add(code);
    newRef = { assetType: 'drift_trail', assetId: next.body.data.assetId };

    const refused = await post('LIVE_OPS', '/catalog/admin/items', {
      prefix: 'TRL',
      name: 'M26c e2e trail',
      rarity: 'common',
      priceRc: 1600,
    });
    expect(refused.status).toBe(400);
    expect(refused.body.code).toBe('CATALOG_INVALID');

    const created = await post('LIVE_OPS', '/catalog/admin/items', {
      prefix: 'TRL',
      name: 'M26c e2e trail',
      rarity: 'common',
      priceRc: 600,
      lifecycle: 'draft',
      reason: 'e2e',
    });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      code,
      lifecycle: 'draft',
      created: true,
    });

    expect((await get('PLAYER', `/catalog/item/${code}`)).status).toBe(404);
    const list = await get('PLAYER', '/catalog?includeHidden=true');
    expect(
      (list.body.data as { itemCode: string }[]).some(
        (i) => i.itemCode === code,
      ),
    ).toBe(false);
    expect(
      (await get('PLAYER', `/store/item/${code}?surface=souk`)).status,
    ).toBe(404);

    // Draft: a price edit applies at once (not live yet)
    const edited = await patch('LIVE_OPS', `/catalog/admin/items/${code}`, {
      rev: await rev(code),
      priceRc: 700,
    });
    expect(edited.status).toBe(200);
    expect(edited.body.priceChange).toBeNull();
    expect(edited.body.data.priceRc).toBe(700);

    const archived = await patch('LIVE_OPS', `/catalog/admin/items/${code}`, {
      rev: await rev(code),
      lifecycle: 'archived',
    });
    expect(archived.body.data.lifecycle).toBe('archived');
    expect(
      (
        await request(h.server)
          .delete(`/catalog/admin/items/${code}`)
          .set(as('ADMIN'))
      ).status,
    ).toBe(404);
    const after = await get('LIVE_OPS', '/catalog/admin/next-id?prefix=TRL');
    expect(after.body.data.code).not.toBe(code);
    // the mirror row exists for admin lists / legacy joins
    expect(
      await h.connection.collection('assetData').findOne(newRef),
    ).toMatchObject({
      assetName: { en: 'M26c e2e trail' },
    });
  });

  it('a live price change waits for Bilkesh, then STO-11 with the old version gets PRICE_CHANGED', async () => {
    const card = (await get('PLAYER', `/store/item/${ITEM}?surface=souk`)).body
      .data.card as {
      priceRg: number;
      priceVersionRg: string;
    };
    expect(card.priceRg).toBe(2000);

    const refused = await patch('ADMIN', `/catalog/admin/items/${ITEM}`, {
      rev: await rev(ITEM),
      priceRg: 7000,
      reason: 'e2e',
    });
    expect(refused.body.code).toBe('CATALOG_INVALID');
    const noReason = await patch('ADMIN', `/catalog/admin/items/${ITEM}`, {
      rev: await rev(ITEM),
      priceRg: 1800,
    });
    expect(noReason.body.code).toBe('CATALOG_REASON_REQUIRED');

    const asked = await patch('ADMIN', `/catalog/admin/items/${ITEM}`, {
      rev: await rev(ITEM),
      priceRg: 1800,
      reason: 'M26c e2e price change',
    });
    expect(asked.status).toBe(200);
    expect(asked.body.priceChange).toMatchObject({
      status: 'waiting',
      from: { priceRg: 2000 },
      to: { priceRg: 1800 },
      band: 'legendary · inside',
    });
    const id = asked.body.priceChange.id as string;
    expect(
      (await get('PLAYER', `/store/item/${ITEM}?surface=souk`)).body.data.card
        .priceRg,
    ).toBe(2000);

    const self = await post(
      'ADMIN',
      `/catalog/admin/price-changes/${id}/approve`,
    );
    expect(self.status).toBe(403);
    // BF61 (Lobby Config #11): ADMIN no longer signs off prices at all.
    expect(self.body.code).toBe('CATALOG_NOT_APPROVER');
    expect(
      (await post('LIVE_OPS', `/catalog/admin/price-changes/${id}/approve`))
        .status,
    ).toBe(403);

    const waiting = await get(
      'LEAD',
      '/catalog/admin/price-changes?status=waiting',
    );
    expect(
      (waiting.body.data as { id: string }[]).some((c) => c.id === id),
    ).toBe(true);

    const ok = await post(
      'LEAD',
      `/catalog/admin/price-changes/${id}/approve`,
      { reason: 'signed off in e2e' },
    );
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('applied');

    const now = (await get('PLAYER', `/store/item/${ITEM}?surface=souk`)).body
      .data.card;
    expect(now.priceRg).toBe(1800);
    expect(now.priceVersionRg).toBe(priceVersion(ITEM, 'RG', 1800));
    const quote = await post('PLAYER', '/store/quote', {
      itemCode: ITEM,
      currency: 'RG',
      priceVersion: card.priceVersionRg,
    });
    expect(quote.status).toBe(409);
    expect(quote.body).toMatchObject({ code: 'PRICE_CHANGED', price: 1800 });

    const audit = await h.connection
      .collection('admin_audit_log')
      .countDocuments({
        target: { $regex: `^catalog:${ITEM}` },
        at: { $gte: started },
      });
    expect(audit).toBeGreaterThanOrEqual(2);
  });

  it('a live sale holds a signed-off change until the sale ends', async () => {
    storeCfg = ON_SALE;
    const asked = await patch('LIVE_OPS', `/catalog/admin/items/${ITEM}`, {
      rev: await rev(ITEM),
      priceRg: 1900,
      reason: 'M26c e2e after the sale',
    });
    const id = asked.body.priceChange.id as string;
    const ok = await post('LEAD', `/catalog/admin/price-changes/${id}/approve`);
    expect(ok.body.data).toMatchObject({
      status: 'approved',
      waitDealId: 'SAL-97',
    });
    expect(new Date(ok.body.data.effectiveAt).toISOString()).toBe(
      '2027-03-27T00:00:00.000Z',
    );
    const svc = h.app.get(CatalogAdminService);
    expect(await svc.applyDue()).toBe(0);

    storeCfg = NO_DEALS;
    setDay(new Date('2027-03-28T08:00:00.000Z'));
    expect(await svc.applyDue()).toBe(1);
    const detail = await get('LIVE_OPS', `/catalog/admin/items/${ITEM}`);
    expect(detail.body.data.priceRg).toBe(1900);
    expect(detail.body.data.changes[0]).toMatchObject({ status: 'applied' });
    setDay(SALE_DAY);
  });

  it('ADM-15 Defaults: starter reads default_photo / default_frame; Live Ops validates the final art', async () => {
    const res = await get('LIVE_OPS', '/config/admin/starter');
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.data.active.payload).sort()).toEqual([
      'default_frame',
      'default_photo',
    ]);
    const v = await post('LIVE_OPS', '/config/admin/starter/validate', {
      payload: { default_photo: 'profile_100', default_frame: 'frame_01' },
    });
    expect(v.status).toBe(200);
    expect(v.body.data.valid).toBe(true);
  });
});
