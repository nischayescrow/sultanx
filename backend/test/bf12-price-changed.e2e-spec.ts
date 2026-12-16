/**
 * BF12 · STO-11b "Price changed" (Store Catalog #12) against the development
 * Mongo (transactions on, as on the servers): the Captain opens an item
 * (GET /store/item/:code → price + priceVersion), live ops puts it on sale
 * (`store` config, stubbed in-process: no config write), then
 * - the quote and the purchase with the version the Captain saw are refused
 *   with 409 PRICE_CHANGED + the new price and version; nothing is charged,
 *   no order is written;
 * - the purchase with the new version (same key: the refused attempt wrote
 *   nothing) buys once at the new price; a retry charges nothing.
 * The client never sends a price. The guest and every row the run wrote are
 * removed afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand bf12-price-changed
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
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';
import { STORE_ITEMS } from '../src/modules/store/front/store-items';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { priceVersion } from '../src/modules/store/front/price-version';
import { signUp } from './utils/sign-up';

const DAY = 86_400_000;
/** A day with no deal on UGL-005 unless the test turns the sale on (same date as M17's sale test). */
const SALE_DAY = new Date('2027-03-25T08:00:00.000Z');
const ITEM = 'UGL-005';

describe('BF12 STO-11b price changed between the read and the buy (e2e)', () => {
  let h: E2eHarness;
  /** BF68: puts the shared Store rows back (taken before the first write). */
  let storeGuard: StoreRowsGuard | undefined;
  let cap: GuestSession;
  let wallet: WalletService;
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  const NO_DEALS: typeof STORE_DEFAULTS = {
    ...STORE_DEFAULTS,
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
    sales: [],
  };
  const ON_SALE: typeof STORE_DEFAULTS = {
    ...NO_DEALS,
    sales: [
      {
        id: 'SAL-98',
        name: 'BF12 Sale',
        starts_at: '2027-03-24T00:00:00.000Z',
        ends_at: '2027-03-27T00:00:00.000Z',
        items: [{ item: ITEM, pct: 30 }],
      },
    ],
  };
  let storeCfg = NO_DEALS;

  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const rg = async (s: GuestSession) =>
    (await call(s, 'get', '/wallet/balances')).body.data.totalRg as number;
  const orders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .find({ userId: new Types.ObjectId(s.mongoId) })
      .toArray();
  /** Dev sign-ups own most store items: drop the store items but cars / stickers (as M17). */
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
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (SALE_DAY.getTime() - Date.now()) / DAY,
    );
    cap = await h.auth('bf12-captain');
    await signUp(h.connection, cap); // TC-827: RG buys need a sign-up
    await unown(cap);
    await wallet.applyCredit({
      userId: cap.mongoId,
      currency: WalletCurrency.RG,
      amount: 3000,
      source: WalletSource.ADMIN,
      referenceType: 'bf12_e2e',
      idempotencyKey: `bf12-e2e:${cap.mongoId}:rg`,
    });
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
    const ids = cap ? [new Types.ObjectId(cap.mongoId)] : [];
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

  it('read → price changes → PRICE_CHANGED (nothing charged) → buy with the new version once; a retry charges nothing', async () => {
    // The Captain opens the item: full price + its version.
    const item = await call(cap, 'get', `/store/item/${ITEM}?surface=souk`);
    expect(item.status).toBe(200);
    const seen = item.body.data.card as {
      priceRg: number;
      listRg: number | null;
      priceVersionRg: string;
    };
    expect(seen.priceRg).toBe(2000);
    expect(seen.listRg).toBeNull();
    expect(seen.priceVersionRg).toBe(priceVersion(ITEM, 'RG', 2000));
    const before = await rg(cap);

    // Live ops puts it on sale (−30 % → 1,400 RG) before the Captain taps Buy.
    storeCfg = ON_SALE;
    const quote = await call(cap, 'post', '/store/quote', {
      itemCode: ITEM,
      currency: 'RG',
      priceVersion: seen.priceVersionRg,
    });
    expect(quote.status).toBe(409);
    expect(quote.body).toMatchObject({
      code: 'PRICE_CHANGED',
      price: 1400,
      listPrice: 2000,
      priceVersion: priceVersion(ITEM, 'RG', 1400),
    });

    const key = `bf12-e2e-${Date.now()}`;
    const stale = await call(cap, 'post', '/store/purchase', {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: key,
      priceVersion: seen.priceVersionRg,
    });
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({ code: 'PRICE_CHANGED', price: 1400 });
    expect(await rg(cap)).toBe(before);
    expect(await orders(cap)).toHaveLength(0);

    // STO-11b Confirm: the same key with the new version.
    const fresh = stale.body.priceVersion as string;
    const buy = await call(cap, 'post', '/store/purchase', {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: key,
      priceVersion: fresh,
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data).toMatchObject({
      replay: false,
      itemCode: ITEM,
      price: 1400,
      listPrice: 2000,
    });
    expect(buy.body.data.balances.rg).toBe(before - 1400);

    const again = await call(cap, 'post', '/store/purchase', {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: key,
      priceVersion: fresh,
    });
    expect(again.status).toBe(200);
    expect(again.body.data.replay).toBe(true);
    expect(await rg(cap)).toBe(before - 1400);
    expect(await orders(cap)).toHaveLength(1);
  });

  it('the client never sends a price: an unknown body field is refused (400)', async () => {
    const res = await call(cap, 'post', '/store/purchase', {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: `bf12-e2e-price-${Date.now()}`,
      price: 1,
    });
    expect(res.status).toBe(400);
  });
});
