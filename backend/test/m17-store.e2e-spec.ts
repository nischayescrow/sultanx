/**
 * M17 · Store front and RC/RG spend against the development Mongo
 * (transactions on, as on the servers):
 * - an RC purchase: the balance drops by the server price, the item is in
 *   inventory and equips in the Garage; a retry with the same key charges
 *   nothing; not enough RC / RG → 400 insufficient_* (STO-13);
 * - an RG purchase never touches RC; no purchase ever credits RC;
 * - a bought car arrives with its kit pre-installed and leaves the catalog;
 *   owned cars never show;
 * - Daily Deal and Seasonal Sale prices (RG, rounded down to 10);
 * - Day 7 exclusives and resting items are refused; Archive votes;
 * - Battle Pass Premium / Premium Plus (Kanak's M23) through this pipeline;
 * - the Day 5 drop-car rental (MF4 hook).
 * Store time is moved with STORE_TIME_OFFSET_DAYS and the `store` config is
 * stubbed in-process (no config write). The guests and every M17 row the run
 * wrote are removed afterwards.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m17-store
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
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';
import {
  DAILY_EXCLUSIVE_CODES,
  catalogItem,
} from '../src/modules/catalog/catalog.data';
import { BattlePassService } from '../src/modules/battle-pass/battle-pass.service';
import { StoreFrontService } from '../src/modules/store/front/store-front.service';
import { StorePurchaseService } from '../src/modules/store/purchase/store-purchase.service';
import { StoreGrantService } from '../src/modules/store/purchase/store-grant.service';
import { StoreRentalService } from '../src/modules/store/rental/store-rental.service';
import { ClockService } from '../src/modules/clock/clock.service';
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { UserRole } from '../src/modules/user/schemas/user.schema';
import { signUp } from './utils/sign-up';

const DAY = 86_400_000;
/** Saturday in the Night Falcon drop week (released 18 Feb), 44 days after launch. */
const STORE_DAY = new Date('2027-02-20T08:00:00.000Z');
/** A Seasonal Sale day. */
const SALE_DAY = new Date('2027-03-25T08:00:00.000Z');
const IN_BP1 = new Date('2027-02-12T09:00:00Z'); // BP1 = Feb 2027 (BF19 launch calendar)

type Card = {
  itemCode: string;
  priceRc: number | null;
  priceRg: number | null;
  listRg: number | null;
  deal: { pct: number } | null;
  tag: string | null;
};

describe('M17 store + purchase pipeline (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let cap: GuestSession;
  let rich: GuestSession;
  let wallet: WalletService;
  const guests: GuestSession[] = [];
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  // Daily Deal off except in its own test (its 60-day cooldown would block the override).
  const BASE_CFG = {
    ...STORE_DEFAULTS,
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
  };
  let storeCfg = BASE_CFG;

  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'put' | 'delete' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const storeAt = (d: Date) => {
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (d.getTime() - Date.now()) / DAY,
    );
  };
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const credit = (s: GuestSession, currency: 'RC' | 'RG', amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency[currency],
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm17_e2e',
      idempotencyKey: `m17-e2e:${s.mongoId}:${currency}:${amount}:${Math.random()}`,
    });
  const owned = async (s: GuestSession) => {
    const res = await call(s, 'get', '/inventory/user/items');
    expect(res.status).toBe(200);
    return res.body.data.items as { itemCode: string | null; source: string }[];
  };
  const orders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .find({ userId: new Types.ObjectId(s.mongoId) })
      .toArray();
  const key = (tag: string) => `m17-e2e-${tag}-${Date.now()}`;
  /**
   * Dev sign-ups get the dev default item set (most store items). The
   * throwaway guest drops every store item but the cars, so the tests can buy.
   */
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
      .updateOne({ userId: new Types.ObjectId(s.mongoId) }, { $pull: pull });
    await h.redis.del(`playerInventoryData:user:mongo:${s.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${s.mongoId}`);
  };
  /** TC-827: RG buyers are signed up; `cap` stays a guest (RC, BF28). */
  const guest = async (label: string, signedUp = true) => {
    const s = await h.auth(label);
    guests.push(s);
    await unown(s);
    if (signedUp) await signUp(h.connection, s);
    return s;
  };

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    storeGuard = new StoreRowsGuard(h.connection);
    await storeGuard.snapshot();
    wallet = h.app.get(WalletService);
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
    storeAt(STORE_DAY);
    cap = await guest('m17-captain', false);
    rich = await guest('m17-rich');
  }, 180000);

  afterAll(async () => {
    restore.forEach((s) => s.mockRestore());
    if (prevOffset === undefined) delete process.env.STORE_TIME_OFFSET_DAYS;
    else process.env.STORE_TIME_OFFSET_DAYS = prevOffset;
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    // Also when beforeAll or a test failed; does nothing without a snapshot.
    await storeGuard
      ?.restore()
      .catch((err: unknown) => console.error('store rows NOT restored', err));
    const ids = guests.map((g) => new Types.ObjectId(g.mongoId));
    const db = h.connection;
    await Promise.all([
      ...[
        'store_orders',
        'store_players',
        'store_votes',
        'store_rentals',
        'wallet_transactions',
      ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
    ]);
    await closeHarness(h);
  }, 120000);

  it('front, showroom and catalog never show owned cars', async () => {
    const front = await call(cap, 'get', '/store/front');
    expect(front.status).toBe(200);
    expect(front.body.data.drop.name).toBe('Night Falcon');
    expect(front.body.data.footer.nextDrop.at).toBeDefined();
    const mine = new Set((await owned(cap)).map((i) => i.itemCode));
    const floor = front.body.data.showroom.pedestals as { card: Card }[];
    floor.forEach((p) => expect(mine.has(p.card.itemCode)).toBe(false));
    const cat = await call(cap, 'get', '/store/catalog?sort=price_asc');
    expect(cat.status).toBe(200);
    const cars = cat.body.data.cars as Card[];
    expect(cars.length).toBeGreaterThan(0);
    // Featured "Refreshes in": the 3-day strip block's end, not the weekly drop.
    const ends = Date.parse(cat.body.data.featuredEndsAt as string);
    const now = Date.parse(cat.body.data.serverTime as string);
    expect(ends).toBeGreaterThan(now);
    expect(ends - now).toBeLessThanOrEqual(3 * 24 * 3600 * 1000);
    cars.forEach((c) => {
      expect(mine.has(c.itemCode)).toBe(false);
      // Unreleased cars never show (Night Specter debuts 06 May).
      expect(c.itemCode).not.toBe('CAR-022');
    });
  });

  it('RC purchase: balance drops by the server price, item in inventory, equips in the Garage; a retry charges nothing', async () => {
    const list = await call(
      cap,
      'get',
      '/store/souk/accessories?type=rim&currency=RC&sort=price_asc',
    );
    expect(list.status).toBe(200);
    const pick = (list.body.data.items as Card[])[0];
    expect(pick?.priceRc).toBeGreaterThan(0);
    await credit(cap, 'RC', pick.priceRc!);
    const before = await balances(cap);

    const quote = await call(cap, 'post', '/store/quote', {
      itemCode: pick.itemCode,
      currency: 'RC',
    });
    expect(quote.status).toBe(200);
    expect(quote.body.data.price).toBe(pick.priceRc);
    const k = key('rc');
    const buy = await call(cap, 'post', '/store/purchase', {
      itemCode: pick.itemCode,
      currency: 'RC',
      idempotencyKey: k,
      quoteId: quote.body.data.quoteId,
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data).toMatchObject({
      replay: false,
      itemCode: pick.itemCode,
      price: pick.priceRc,
    });
    expect(buy.body.data.balances.rc).toBe(before.rc - pick.priceRc!);
    expect(buy.body.data.balances.rg).toBe(before.rg);

    const inv = await owned(cap);
    expect(inv.find((i) => i.itemCode === pick.itemCode)?.source).toBe('store');
    const equip = await call(cap, 'patch', '/inventory/user/equip', {
      slot: 'rims',
      assetId: catalogItem(pick.itemCode)!.assetId,
    });
    expect(equip.status).toBe(200);

    const again = await call(cap, 'post', '/store/purchase', {
      itemCode: pick.itemCode,
      currency: 'RC',
      idempotencyKey: k,
    });
    expect(again.status).toBe(200);
    expect(again.body.data.replay).toBe(true);
    expect((await balances(cap)).rc).toBe(before.rc - pick.priceRc!);
    expect(await orders(cap)).toHaveLength(1);

    const order = await call(
      cap,
      'get',
      `/store/orders/${buy.body.data.orderId}`,
    );
    expect(order.status).toBe(200);
    expect(order.body.data.granted[0].itemCode).toBe(pick.itemCode);

    // Owned: gone from the list; a new key is refused.
    const after = await call(cap, 'get', '/store/souk/accessories?type=rim');
    expect(
      (after.body.data.items as Card[]).some(
        (c) => c.itemCode === pick.itemCode,
      ),
    ).toBe(false);
    const dup = await call(cap, 'post', '/store/purchase', {
      itemCode: pick.itemCode,
      currency: 'RC',
      idempotencyKey: key('dup'),
    });
    expect(dup.status).toBe(409);
    expect(JSON.stringify(dup.body)).toContain('ALREADY_OWNED');
  });

  it('BF70 · TC-304: a photo pack gives its photos; the Garage lists them, EQUIP on the pack puts on the first; the Royal and Desert Packs are off sale', async () => {
    const pack = catalogItem('PHO-002')!;
    const buyer = await guest('m17-photo', false);
    await credit(buyer, 'RC', pack.priceRc!);
    const before = await balances(buyer);
    const k = key('pack');
    const body = { itemCode: pack.code, currency: 'RC', idempotencyKey: k };
    const buy = await call(buyer, 'post', '/store/purchase', body);
    expect(buy.status).toBe(200);
    expect((await balances(buyer)).rc).toBe(before.rc - pack.priceRc!);

    const photos = async () => {
      const res = await call(
        buyer,
        'get',
        '/inventory/user?fields=owned_avatars,equipped_avatar',
      );
      expect(res.status).toBe(200);
      const d = res.body.data as {
        owned_avatars: { assetId: number; packCode?: string }[];
        equipped_avatar: number;
      };
      return {
        pack: d.owned_avatars
          .filter((x) => x.packCode === pack.code)
          .map((x) => x.assetId),
        all: d.owned_avatars.map((x) => x.assetId),
        equipped: d.equipped_avatar,
      };
    };
    const mine = await photos();
    expect(mine.pack).toEqual(pack.photos);
    expect(mine.all).not.toContain(pack.assetId);
    expect(mine.equipped).not.toBe(pack.assetId);
    // the Garage's own list too
    const list = await owned(buyer);
    expect(list.filter((i) => i.itemCode === pack.code)).toHaveLength(0);
    expect(
      list.filter((i) => (i as { packCode?: string }).packCode === pack.code),
    ).toHaveLength(6);

    const equip = await call(buyer, 'patch', '/inventory/user/equip', {
      slot: 'photo',
      assetId: pack.assetId,
    });
    expect(equip.status).toBe(200);
    expect((await photos()).equipped).toBe(pack.photos![0]);

    // a retry and a second purchase give and charge nothing
    expect(
      (await call(buyer, 'post', '/store/purchase', body)).body.data.replay,
    ).toBe(true);
    expect((await photos()).pack).toEqual(pack.photos);
    const dup = await call(buyer, 'post', '/store/purchase', {
      ...body,
      idempotencyKey: key('pack2'),
    });
    expect(dup.status).toBe(409);
    expect((await balances(buyer)).rc).toBe(before.rc - pack.priceRc!);

    const royal = await call(rich, 'post', '/store/purchase', {
      itemCode: 'PHO-003',
      currency: 'RG',
      idempotencyKey: key('royal'),
    });
    expect(royal.status).toBeGreaterThanOrEqual(400);
    const rcBefore = (await balances(rich)).rc;
    const desert = await call(rich, 'post', '/store/purchase', {
      itemCode: 'PHO-001',
      currency: 'RC',
      idempotencyKey: key('desert'),
    });
    expect(desert.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(desert.body)).toContain('NOT_FOR_SALE');
    expect((await balances(rich)).rc).toBe(rcBefore);
    const souk = await call(
      rich,
      'get',
      '/store/souk/identity?type=photo&sort=price_asc',
    );
    const codes = (souk.body.data.items as Card[]).map((c) => c.itemCode);
    expect(codes).toContain('PHO-002');
    expect(codes).not.toContain('PHO-003');
    expect(codes).not.toContain('PHO-001');
  });

  it('not enough RC / RG → 400 insufficient (STO-13), nothing charged', async () => {
    const before = await balances(rich);
    expect(before.rg).toBeLessThan(2000);
    const res = await call(rich, 'post', '/store/purchase', {
      itemCode: 'UGL-005',
      currency: 'RG',
      idempotencyKey: key('short'),
    });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain('insufficient_rg');
    expect(await balances(rich)).toEqual(before);
  });

  it('TC-827: a guest who has not signed up spends RC but not RG (403 guest_must_link, nothing charged); signed up, the same buy goes through', async () => {
    const g = await guest('m17-tc827', false);
    // As on the QA phone: RG only from an admin gift (a guest cannot buy RG).
    await credit(g, 'RG', 2000);
    const before = await balances(g);
    const ask = {
      itemCode: 'UGL-005',
      currency: 'RG',
      idempotencyKey: key('tc827'),
    };
    const refused = await call(g, 'post', '/store/purchase', ask);
    expect(refused.status).toBe(403);
    expect(JSON.stringify(refused.body)).toContain('guest_must_link');
    expect(await balances(g)).toEqual(before);
    expect(await orders(g)).toHaveLength(0);

    // A guest with no RG at all is sent to Sign up too, not to STO-13.
    const empty = await guest('m17-tc827-empty', false);
    const noRg = await call(empty, 'post', '/store/purchase', {
      ...ask,
      idempotencyKey: key('tc827-empty'),
    });
    expect(noRg.status).toBe(403);
    expect(JSON.stringify(noRg.body)).toContain('guest_must_link');

    await signUp(h.connection, g);
    const paid = await call(g, 'post', '/store/purchase', ask);
    expect(paid.status).toBe(200);
    expect(paid.body.data.balances).toEqual({
      rc: before.rc,
      rg: before.rg - 2000,
    });
  });

  it('RG car purchase: never touches RC; the car comes with its kit and leaves the catalog', async () => {
    await credit(rich, 'RG', 3000);
    const before = await balances(rich);
    const buy = await call(rich, 'post', '/store/purchase', {
      itemCode: 'CAR-003',
      currency: 'RG',
      idempotencyKey: key('car'),
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data.price).toBe(3000);
    expect(buy.body.data.balances).toEqual({
      rc: before.rc,
      rg: before.rg - 3000,
    });
    const codes = (
      buy.body.data.granted as { itemCode: string; kit: boolean }[]
    ).map((g) => g.itemCode);
    expect(codes).toEqual(
      expect.arrayContaining([
        'CAR-003',
        'CAR-003-K1',
        'CAR-003-K2',
        'CAR-003-K3',
        'CAR-003-K4',
      ]),
    );
    const cfg = await h.connection.collection('car-configs').findOne({
      userId: new Types.ObjectId(rich.mongoId),
      skinAssetId: catalogItem('CAR-003')!.assetId,
    });
    expect(cfg?.eqpRims).toBe(catalogItem('CAR-003-K1')!.assetId);
    expect(cfg?.defaultConfig?.eqpExhaustFx).toBe(
      catalogItem('CAR-003-K3')!.assetId,
    );
    const cat = await call(rich, 'get', '/store/catalog');
    expect(
      (cat.body.data.cars as Card[]).some((c) => c.itemCode === 'CAR-003'),
    ).toBe(false);
    const rcRows = await h.connection
      .collection('wallet_transactions')
      .countDocuments({
        userId: new Types.ObjectId(rich.mongoId),
        currency: LedgerAsset.RC,
        source: {
          $in: ['store', 'iap', 'bundle', 'vault', 'subscription', 'promo'],
        },
      });
    expect(rcRows).toBe(0);
  });

  // Before the Daily Deal / Sale tests: no deal of this run is on the cooldown yet.
  it('ADM-12 (M26): deals overview + Discount Engine checks, staff only', async () => {
    const ops = await guest('m17-liveops');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(ops.mongoId) },
        { $set: { role: UserRole.LIVE_OPS } },
      );
    storeCfg = {
      ...BASE_CFG,
      sales: [
        {
          id: 'SAL-98',
          name: 'Check Sale',
          starts_at: '2027-03-24T00:00:00.000Z',
          ends_at: '2027-03-27T00:00:00.000Z',
          items: [{ item: 'UGL-005', pct: 30 }],
        },
      ],
    };
    storeAt(new Date('2027-03-20T08:00:00.000Z'));
    const check = (q: string) =>
      call(ops, 'get', `/store/admin/deal-check?${q}`);
    const failed = (body: {
      data: { checks: { id: string; ok: boolean }[] };
    }) => body.data.checks.filter((c) => !c.ok).map((c) => c.id);
    try {
      expect((await call(cap, 'get', '/store/admin/deals')).status).toBe(403);
      expect(
        (
          await call(
            cap,
            'get',
            '/store/admin/deal-check?item=UGL-005&instrument=daily_deal&pct=25',
          )
        ).status,
      ).toBe(403);

      const ov = await call(ops, 'get', '/store/admin/deals');
      expect(ov.status).toBe(200);
      expect(ov.body.data).toMatchObject({
        dailyDeal: null,
        sale: null,
        onDeal: 0,
        shareCapPct: 10,
        bundlesEnabled: false,
        nextSale: { id: 'SAL-98', name: 'Check Sale', items: 1 },
      });
      expect(ov.body.data.rgCatalog).toBeGreaterThan(0);

      // A Daily Deal the day after: every check passes; 2,000 RG at 25 % → 1,500.
      const ok = await check(
        'item=UGL-005&instrument=daily_deal&pct=25&day=2027-03-21',
      );
      expect(ok.status).toBe(200);
      expect(ok.body.data).toMatchObject({
        itemCode: 'UGL-005',
        listRg: 2000,
        priceRg: 1500,
        ok: true,
      });
      // Inside SAL-98: no stacking (#10), catalog share 30 % (#9).
      const stacked = await check(
        'item=UGL-005&instrument=daily_deal&pct=25&day=2027-03-25',
      );
      expect(failed(stacked.body)).toEqual(['stacking']);
      expect(stacked.body.data.shareCapPct).toBe(30);
      // Out of the Daily Deal band (#6).
      const deep = await check(
        'item=UGL-005&instrument=daily_deal&pct=35&day=2027-03-21',
      );
      expect(failed(deep.body)).toEqual(['band']);
      // The sale row re-checked against its own sale: no stacking with itself.
      const own = await check(
        'item=UGL-005&instrument=seasonal_sale&pct=30&sale=SAL-98&startsAt=2027-03-24T00:00:00.000Z&endsAt=2027-03-27T00:00:00.000Z',
      );
      expect(own.body.data.ok).toBe(true);

      expect(
        (await check('item=XXX-999&instrument=daily_deal&pct=25')).status,
      ).toBe(400);
      expect(
        (await check('item=UGL-005&instrument=bundle&pct=25')).status,
      ).toBe(400);
    } finally {
      storeAt(STORE_DAY);
      storeCfg = BASE_CFG;
    }
  });

  it('ADM-13 (M26): Friday retro read, staff only; next week pick is reported', async () => {
    const ops = await guest('m17-retro');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(ops.mongoId) },
        { $set: { role: UserRole.LIVE_OPS } },
      );
    try {
      expect((await call(cap, 'get', '/store/admin/retro')).status).toBe(403);
      const r = await call(ops, 'get', '/store/admin/retro');
      expect(r.status).toBe(200);
      const d = r.body.data;
      expect(d.pools.cars).toBeGreaterThan(0);
      expect(d.pools.carCap).toBe(48);
      expect(d.pools.accessoryCap).toBe(100);
      expect(d.guaranteeDays).toBe(21);
      expect(d.coveragePct).toBeGreaterThanOrEqual(0);
      expect(d.coveragePct).toBeLessThanOrEqual(100);
      expect(d.pick).toBeNull();
      expect(Array.isArray(d.restCandidates)).toBe(true);
      expect(Array.isArray(d.redropPicks)).toBe(true);
      // A12: veto month on the GST clock; protected rows carry their reason;
      // Re-Drop votes split into free votes + rentals.
      expect(d.vetoMonth).toMatch(/^\d{4}-\d{2}$/);
      for (const r of d.restCandidates as { protected: unknown }[]) {
        expect([null, 'new', 'earned_edition', 'live_deal']).toContain(
          r.protected,
        );
      }
      for (const p of d.redropPicks as Record<string, number>[]) {
        expect(p.votes).toBe(p.freeVotes + p.rentals);
      }
      // Next drop week: within 7 days of now (Surfacing #8).
      const ahead = Date.parse(d.weekOf) - Date.parse(d.now);
      expect(ahead).toBeGreaterThan(0);
      expect(ahead).toBeLessThanOrEqual(7 * DAY);
      // Up to 3 cars; none when every pool car was on a pedestal in the last
      // 6 weeks (shared dev data), so the rows are checked only when present.
      const curated = d.curated as { itemCode: string; picked: boolean }[];
      expect(curated.length).toBeLessThanOrEqual(3);
      for (const c of curated) {
        expect(c).toMatchObject({
          itemCode: expect.stringMatching(/^CAR-\d{3}$/),
          picked: false,
        });
      }

      // Live-ops picks for that week land in `store.pedestals`.
      const first = curated[0]?.itemCode ?? 'CAR-001';
      storeCfg = {
        ...BASE_CFG,
        pedestals: [{ week_of: d.weekOf, mirage: null, curated: [first] }],
      } as typeof BASE_CFG;
      const again = await call(ops, 'get', '/store/admin/retro');
      expect(again.body.data.pick).toEqual({ mirage: null, curated: [first] });
      if (curated.length) {
        const picked = (
          again.body.data.curated as { itemCode: string; picked: boolean }[]
        ).find((c) => c.itemCode === first);
        expect(picked?.picked).toBe(true);
      }
    } finally {
      storeCfg = BASE_CFG;
    }
  });

  it('ADM-02 (M26): Overview KPIs + decision queues, any staff role, counts only', async () => {
    const viewer = await guest('m26-overview');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(viewer.mongoId) },
        { $set: { role: UserRole.VIEWER } },
      );
    expect((await call(cap, 'get', '/admin/overview')).status).toBe(403);
    const r = await call(viewer, 'get', '/admin/overview');
    expect(r.status).toBe(200);
    const d = r.body.data;
    // Master Index #11: 7 modes, Training / Drift Club / Duel / Elimination at launch.
    expect(d.kpis.modes.total).toBe(7);
    expect(d.kpis.modes.live).toBe(d.kpis.modes.codes.length);
    expect(['none', 'scheduled', 'warning', 'active']).toContain(
      d.kpis.maintenance.phase,
    );
    expect(typeof d.kpis.prosperity.index).toBe('number');
    expect(typeof d.kpis.push.global_enabled).toBe('boolean');
    expect(d.kpis.experiments.running).toBeGreaterThanOrEqual(0);
    expect(d.kpis.experiments.paused).toBeGreaterThanOrEqual(0);
    const queues = d.queues as {
      key: string;
      open: number;
      oldest_at: string | null;
    }[];
    expect(queues.map((q) => q.key)).toEqual([
      'reports',
      'anti_cheat',
      'appeals',
      'tickets',
      'campaigns',
      'experiments',
      'rest',
      'coverage',
    ]);
    for (const q of queues) {
      expect(q.open).toBeGreaterThanOrEqual(0);
      if (q.oldest_at !== null) {
        expect(Date.parse(q.oldest_at)).toBeLessThanOrEqual(Date.parse(d.now));
      }
    }
    // Counts only: no player ids or names leave this route.
    expect(JSON.stringify(d)).not.toMatch(/userId|playerId|mongoId/);
  });

  it('ADM-50 (M26): leaderboard settings, view-only, live rank thresholds', async () => {
    const lead = await guest('m26-lb-settings');
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(lead.mongoId) },
        { $set: { role: UserRole.LEAD } },
      );
    const path = '/leaderboard/admin/settings';
    expect((await call(cap, 'get', path)).status).toBe(403);
    const r = await call(lead, 'get', path);
    expect(r.status).toBe(200);
    // Leaderboards R3/R4/R6/R18/R19/R21, R31 crew minimum, A2 thresholds.
    expect(r.body.data).toEqual({
      seasonal: {
        min_matches: 5,
        top: 100,
        window: 25,
        percent_min_qualified: 1000,
        refresh_s: 60,
      },
      stats: { min_matches: 1, refresh_s: 300 },
      crew: { min_members: 3 },
      thresholds: [
        { rank: 5, rxp: 200 },
        { rank: 4, rxp: 1700 },
        { rank: 3, rxp: 3950 },
        { rank: 2, rxp: 6950 },
        { rank: 1, rxp: 12950 },
      ],
    });
  });

  it('Daily Deal: 25 % off the RG price, rounded down to 10; RC price stays full', async () => {
    storeCfg = {
      ...STORE_DEFAULTS,
      daily_deal: {
        enabled: true,
        depth_pct: 25,
        overrides: [{ day: '2027-02-21', item: 'RIM-005', depth_pct: 25 }],
      },
    };
    storeAt(new Date('2027-02-21T08:00:00.000Z'));
    const souk = await call(rich, 'get', '/store/souk');
    expect(souk.status).toBe(200);
    const deal = (souk.body.data.shelf as { slot: string; card: Card }[]).find(
      (x) => x.slot === 'deal',
    );
    expect(deal?.card).toMatchObject({
      itemCode: 'RIM-005',
      priceRg: 560,
      listRg: 750,
      tag: 'DEAL',
    });
    await credit(rich, 'RG', 560);
    const before = await balances(rich);
    const buy = await call(rich, 'post', '/store/purchase', {
      itemCode: 'RIM-005',
      currency: 'RG',
      idempotencyKey: key('deal'),
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data).toMatchObject({ price: 560, listPrice: 750 });
    expect(buy.body.data.balances.rg).toBe(before.rg - 560);
    storeAt(STORE_DAY);
    storeCfg = BASE_CFG;
  });

  it('Seasonal Sale: banner + sale row, RG only', async () => {
    storeCfg = {
      ...STORE_DEFAULTS,
      daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
      sales: [
        {
          id: 'SAL-99',
          name: 'Test Sale',
          starts_at: '2027-03-24T00:00:00.000Z',
          ends_at: '2027-03-27T00:00:00.000Z',
          items: [{ item: 'UGL-005', pct: 30 }],
        },
      ],
    };
    storeAt(SALE_DAY);
    const souk = await call(rich, 'get', '/store/souk');
    expect(souk.body.data.sale).toMatchObject({
      id: 'SAL-99',
      name: 'Test Sale',
    });
    expect(souk.body.data.rail.soukSale).toBe(true);
    const row = (souk.body.data.sale.items as Card[]).find(
      (c) => c.itemCode === 'UGL-005',
    );
    expect(row).toMatchObject({ priceRg: 1400, listRg: 2000 });
    storeAt(STORE_DAY);
    storeCfg = BASE_CFG;
  });

  it('Day 7 exclusives and kit items are never sold', async () => {
    const day7 = DAILY_EXCLUSIVE_CODES[0];
    const res = await call(cap, 'post', '/store/purchase', {
      itemCode: day7,
      currency: 'RG',
      idempotencyKey: key('d7'),
    });
    expect(res.status).toBe(403);
    expect(JSON.stringify(res.body)).toContain('NOT_FOR_SALE');
    const kit = await call(cap, 'post', '/store/quote', {
      itemCode: 'CAR-005-K1',
      currency: 'RG',
    });
    expect(kit.status).toBe(400);
  });

  it('BF9: id-0 per-car items are on sale; Sand Scratch (TRL-001, asset 0) buys, equips as 0, unequips to empty (-1)', async () => {
    const ID0 = ['ENG-001', 'EXH-001', 'HRN-001', 'TRL-001', 'UGL-001'];
    for (const code of ID0) {
      const detail = await call(rich, 'get', `/store/item/${code}`);
      expect(detail.status).toBe(200);
    }
    const trails = await call(
      rich,
      'get',
      '/store/souk/accessories?type=drift_trail',
    );
    expect(trails.status).toBe(200);
    expect(JSON.stringify(trails.body)).toContain('"TRL-001"');

    const s = await guest('m17-bf9');
    const price = catalogItem('TRL-001')!.priceRc!;
    await credit(s, 'RC', price);
    const quote = await call(s, 'post', '/store/quote', {
      itemCode: 'TRL-001',
      currency: 'RC',
    });
    expect(quote.status).toBe(200);
    const buy = await call(s, 'post', '/store/purchase', {
      itemCode: 'TRL-001',
      currency: 'RC',
      idempotencyKey: key('bf9'),
      quoteId: quote.body.data.quoteId,
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data.granted[0]).toMatchObject({
      itemCode: 'TRL-001',
      assetId: 0,
    });

    const selected = (l: {
      selectedCar: { carSkinAssetId: number };
      cars: { carSkinAssetId: number; trail: number; underglow: number }[];
    }) =>
      l.cars.find((c) => c.carSkinAssetId === l.selectedCar.carSkinAssetId)!;
    const equip = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'trail',
      assetId: 0,
    });
    expect(equip.status).toBe(200);
    expect(selected(equip.body.data).trail).toBe(0);
    const re = await call(s, 'get', '/inventory/user/loadout');
    expect(selected(re.body.data).trail).toBe(0);
    // the legacy inventory read (race / profile) says 0 too
    const inv = await call(s, 'get', '/inventory/user');
    const skin = (
      inv.body.data.owned_carSkins as {
        assetId: number;
        eqpDriftTail: number;
      }[]
    ).find((c) => c.assetId === re.body.data.selectedCar.carSkinAssetId)!;
    expect(skin.eqpDriftTail).toBe(0);

    const off = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'trail',
      assetId: null,
    });
    expect(off.status).toBe(200);
    expect(selected(off.body.data).trail).toBe(-1);
    const cfg = await h.connection.collection('car-configs').findOne({
      userId: new Types.ObjectId(s.mongoId),
      skinAssetId: re.body.data.selectedCar.carSkinAssetId,
    });
    expect(cfg?.eqpDriftTail).toBeNull();

    // legacy PATCH /inventory/user/update: 0 equips the owned asset 0, -1 empties
    const carSkin = re.body.data.selectedCar.carSkinAssetId as number;
    const legacyOn = await call(s, 'patch', '/inventory/user/update', {
      car_configs: [{ eqpCarSkins: carSkin, eqpDriftTail: 0 }],
    });
    expect(legacyOn.status).toBe(200);
    expect(
      selected((await call(s, 'get', '/inventory/user/loadout')).body.data)
        .trail,
    ).toBe(0);
    const legacyOff = await call(s, 'patch', '/inventory/user/update', {
      car_configs: [{ eqpCarSkins: carSkin, eqpDriftTail: -1 }],
    });
    expect(legacyOff.status).toBe(200);
    expect(
      selected((await call(s, 'get', '/inventory/user/loadout')).body.data)
        .trail,
    ).toBe(-1);
    // an older build's 0 for "empty" on a slot whose asset 0 is not owned
    const oldBuild = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'underglow',
      assetId: 0,
    });
    expect(oldBuild.status).toBe(200);
    expect(selected(oldBuild.body.data).underglow).toBe(-1);
  });

  it('BF9: a pre-BF9 row (0 = empty, no mark) reads as empty; the next write converts and marks it', async () => {
    const s = await guest('m17-bf9-old');
    const l = (await call(s, 'get', '/inventory/user/loadout')).body.data;
    const skin = l.selectedCar.carSkinAssetId as number;
    const where = { userId: new Types.ObjectId(s.mongoId), skinAssetId: skin };
    const configs = h.connection.collection('car-configs');
    await configs.updateOne(where, {
      $set: {
        eqpDriftTail: 0,
        eqpUnderglow: 0,
        'defaultConfig.eqpHornSound': 0,
      },
      $unset: { slotEmptyNull: '' },
    });
    await h.redis.del(`carConfigData:user:${s.mongoId}`);
    type Car = {
      carSkinAssetId: number;
      trail: number;
      underglow: number;
      kit: { horn: number };
    };
    const res = await call(s, 'get', '/inventory/user/loadout');
    const c = (res.body.data.cars as Car[]).find(
      (x) => x.carSkinAssetId === skin,
    )!;
    expect(c.trail).toBe(-1);
    expect(c.underglow).toBe(-1);
    expect(c.kit.horn).toBe(-1);

    // the next write (any slot) turns the row's 0s into null and marks it
    const write = await call(s, 'patch', '/inventory/user/equip', {
      slot: 'exhaust',
      assetId: null,
    });
    expect(write.status).toBe(200);
    const row = await configs.findOne(where);
    expect(row?.slotEmptyNull).toBe(true);
    expect(row?.eqpDriftTail).toBeNull();
    expect(row?.eqpUnderglow).toBeNull();
    expect(row?.defaultConfig?.eqpHornSound).toBeNull();
  });

  it('bundles: paused by default (client config says so) and refused; with the switch on a set buys in one transaction', async () => {
    const cfgRes = await call(cap, 'get', '/config/client');
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.store).toEqual({ bundles_enabled: false });

    const s = await guest('m17-bundle');
    await credit(s, 'RG', 500);
    const before = await balances(s);
    const purchase = h.app.get(StorePurchaseService);
    const grants = h.app.get(StoreGrantService); // exported for M24 Event Sets (Kanak §34)
    const item = STORE_ITEMS.find((i) => i.type === AssetType.DECAL)!;
    const set = (k: string) => ({
      userId: s.mongoId,
      key: k,
      sku: 'event_set:EVT-E2E:BND-001',
      kind: 'event_set',
      itemCode: null,
      currency: 'RG' as const,
      listPrice: 300,
      price: 300,
      deal: null,
    });
    const apply = (session: Parameters<StoreGrantService['grant']>[3]) =>
      grants.grant(s.mongoId, item, new Date(), session);

    await expect(
      purchase.spend(set(key('bnd-off')), apply),
    ).rejects.toMatchObject({
      response: { code: 'BUNDLES_PAUSED' },
    });
    expect(await balances(s)).toEqual(before);
    expect((await owned(s)).some((o) => o.itemCode === item.code)).toBe(false);

    storeCfg = { ...BASE_CFG, bundles_enabled: true };
    try {
      const r = await purchase.spend(set(key('bnd-on')), apply);
      expect(r.created).toBe(true);
      // like POST /store/purchase: refresh the inventory caches after the commit (M24 does the same)
      await grants.afterCommit(s.mongoId, false);
      expect((await balances(s)).rg).toBe(before.rg - 300);
      expect((await owned(s)).some((o) => o.itemCode === item.code)).toBe(true);
    } finally {
      storeCfg = BASE_CFG;
    }
  });

  it('Archive: resting items have no price, take a free vote, cannot be bought', async () => {
    await h.app.get(StoreFrontService).adminRest(['DEC-005'], cap.mongoId);
    const arch = await call(cap, 'get', '/store/archive?space=items');
    const card = (
      arch.body.data.items as { card: Card; voted: boolean }[]
    ).find((x) => x.card.itemCode === 'DEC-005');
    expect(card).toMatchObject({
      voted: false,
      card: { priceRc: null, priceRg: null },
    });
    const vote = await call(cap, 'post', '/store/archive/DEC-005/vote');
    expect(vote.body.data).toMatchObject({ voted: true, created: true });
    const again = await call(cap, 'post', '/store/archive/DEC-005/vote');
    expect(again.body.data.created).toBe(false);
    const buy = await call(cap, 'post', '/store/purchase', {
      itemCode: 'DEC-005',
      currency: 'RC',
      idempotencyKey: key('rest'),
    });
    expect(buy.status).toBe(403);
    expect(JSON.stringify(buy.body)).toContain('RESTING');
  });

  it('Day 5 drop-car rental: granted once per week key, the timer starts on first drive', async () => {
    const rentals = h.app.get(StoreRentalService);
    const useBy = new Date(Date.now() + 3 * DAY);
    const grant = {
      userId: cap.mongoId,
      carId: 'CAR-013',
      minutes: 30,
      useBy,
      idempotencyKey: `daily_rental:${cap.mongoId}:e2e`,
      claimId: 'e2e',
    };
    // G07: a Day 5 rental of an owned car can't start: the dev default set
    // may own the drop car, so the guest drops it first
    await h.connection.collection('player-inventory').updateOne(
      { userId: new Types.ObjectId(cap.mongoId) },
      {
        $pull: {
          ownCarSkins: { assetId: catalogItem('CAR-013')!.assetId! },
        },
      },
    );
    await h.redis.del(`playerInventoryData:user:mongo:${cap.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${cap.mongoId}`);
    const a = await rentals.grant(grant);
    const b = await rentals.grant(grant);
    expect(b.rentalId).toBe(a.rentalId);
    const list = await call(cap, 'get', '/store/rentals');
    expect(list.body.data).toEqual([
      expect.objectContaining({
        carCode: 'CAR-013',
        state: 'granted',
        minutes: 30,
      }),
    ]);
    const start = await call(cap, 'post', `/store/rentals/${a.rentalId}/start`);
    expect(start.status).toBe(200);
    expect(start.body.data.state).toBe('active');
    const detail = await call(cap, 'get', '/store/item/CAR-013');
    expect(detail.body.data.dailyRental).toMatchObject({ state: 'active' });
  });

  describe('Battle Pass (Kanak M23) through the M17 pipeline', () => {
    let bpNow: jest.SpyInstance;
    let linked: jest.SpyInstance;
    beforeAll(() => {
      const bp = h.app.get(BattlePassService);
      bpNow = jest.spyOn(bp, 'now').mockReturnValue(IN_BP1);
      linked = jest
        .spyOn(
          bp as unknown as { accountLinked: () => Promise<boolean> },
          'accountLinked',
        )
        .mockResolvedValue(true);
    });
    afterAll(() => {
      bpNow?.mockRestore();
      linked?.mockRestore();
    });

    it('Premium Plus: one order, 1,250 RG (BF30), never discounted, never RC; a retry charges nothing', async () => {
      const s = await guest('m17-bp-plus');
      await credit(s, 'RG', 1250);
      const before = await balances(s);
      const k = `m17-plus-${Date.now()}`;
      const res = await call(s, 'post', '/battle-pass/premium-plus', {
        passId: 'BP1',
        idempotencyKey: k,
      });
      expect(res.status).toBe(200);
      expect(res.body.active.me.premium).toBe(true);
      const rows = await orders(s);
      expect(rows).toEqual([
        expect.objectContaining({
          sku: 'bp:BP1:premium_plus',
          kind: 'battle_pass',
          currency: 'RG',
          price: 1250,
          deal: null,
          status: 'complete',
        }),
      ]);
      expect(await balances(s)).toEqual({
        rc: before.rc,
        rg: before.rg - 1250,
      });
      const again = await call(s, 'post', '/battle-pass/premium-plus', {
        passId: 'BP1',
        idempotencyKey: k,
      });
      expect(again.status).toBe(200);
      expect(await orders(s)).toHaveLength(1);
      expect((await balances(s)).rg).toBe(before.rg - 1250);
    });

    it('Premium: 1,200 RG through the pipeline', async () => {
      const s = await guest('m17-bp-prem');
      await credit(s, 'RG', 1200);
      const res = await call(s, 'post', '/battle-pass/premium', {
        passId: 'BP1',
        idempotencyKey: `m17-prem-${Date.now()}`,
      });
      expect(res.status).toBe(200);
      expect(await orders(s)).toEqual([
        expect.objectContaining({ sku: 'bp:BP1:premium', price: 1200 }),
      ]);
      expect((await balances(s)).rg).toBe(0);
    });
  });

  it('clock sanity: the store clock moved, the server clock did not', () => {
    expect(h.app.get(ClockService).now().getTime()).toBeLessThan(
      STORE_DAY.getTime(),
    );
  });
});
