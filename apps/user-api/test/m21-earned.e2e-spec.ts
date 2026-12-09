/**
 * M21 · Earned Editions (STO-28; Store Catalog #4, Categories #25, Discount
 * Engine #5; Maulik §37 / §38) against the development Mongo and Redis
 * (transactions on, as on the servers):
 * - `earned_editions` empty (the default): TRL-005 Ember Trace keeps its
 *   shelf price (1,000 RG) and STO-28 doesn't list it;
 * - listed at 7,500 RC: STO-28 and the item detail show it RC only at 7,500,
 *   no RG price, no deal, its normal rarity and the Earned badge;
 * - an RG buy is refused (CURRENCY_NOT_ACCEPTED): nothing charged, no order;
 * - an RC buy: RC −7,500, RG untouched, the item is owned; the order is an
 *   Earned Edition; a retry with the same key charges nothing; no RC credit.
 * The `earned_editions` and `store` keys are stubbed in-process (no config
 * write) and store time is moved with STORE_TIME_OFFSET_DAYS, as in the M17
 * e2e. Guests are `pc2_m21-ee-*`; their orders, store rows, ledger rows and
 * Rename Card rows are removed afterwards (users and inventories by the
 * harness), and the shared TRL-005 store stats are put back as they were.
 *
 * Run: npm run test:e2e -- --runInBand --testPathPatterns=m21-earned --testPathIgnorePatterns=prod-live-api
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { WalletService } from '../src/modules/wallet/wallet.service';
import {
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';
import {
  EARNED_EDITIONS_DEFAULTS,
  type EarnedEditionsConfig,
} from '../src/modules/config/keys/earned-editions.schema';
import { FIELD_BY_TYPE } from '../src/modules/player-inventory/inventory.fields';
import { AssetType } from '../src/modules/assetData/schemas/assetData.schema';
import { catalogItem } from '../src/modules/catalog/catalog.data';
import { signUp } from './utils/sign-up';

const DAY = 86_400_000;
/** 44 days after the launch drop (TRL-005 is a launch item). */
const STORE_DAY = new Date('2027-02-20T08:00:00.000Z');
const CODE = 'TRL-005';
const PRICE_RC = 7500;
const SHARED_STATS = ['store_item_stats', 'store_item_cycles'];

type Card = {
  itemCode: string;
  rarity: string | null;
  earnedEdition: boolean;
  priceRc: number | null;
  priceRg: number | null;
  listRg: number | null;
  deal: unknown;
  tag: string | null;
};

describe('M21 Earned Editions (e2e)', () => {
  let h: E2eHarness;
  let wallet: WalletService;
  let buyer: GuestSession;
  const restore: jest.SpyInstance[] = [];
  const prevOffset = process.env.STORE_TIME_OFFSET_DAYS;
  const prevTx = process.env.MONGO_TRANSACTIONS;
  // No sales, Re-Drops or Daily Deal: the run writes no shared store slots.
  const STORE_CFG = {
    ...STORE_DEFAULTS,
    sales: [],
    redrops: [],
    daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
  };
  let earned: EarnedEditionsConfig = EARNED_EDITIONS_DEFAULTS;
  /** TRL-005 rows in the shared store stats before the run (put back after). */
  const before: Record<string, Record<string, unknown>[]> = {};

  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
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
      referenceType: 'm21_e2e',
      idempotencyKey: `m21-ee-e2e:${s.mongoId}:${currency}:${amount}:${Math.random()}`,
    });
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const orders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .find({ userId: oid(s) })
      .toArray();
  const earnedCard = async (s: GuestSession) => {
    const res = await call(s, 'get', '/store/earned');
    expect(res.status).toBe(200);
    return (res.body.data.items as Card[]).find((c) => c.itemCode === CODE);
  };
  const key = (tag: string) => `m21-ee-e2e-${tag}-${Date.now()}`;

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    h = await createE2eHarness();
    wallet = h.app.get(WalletService);
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config);
    restore.push(
      jest
        .spyOn(config, 'get')
        .mockImplementation(((k: string) =>
          k === 'store'
            ? Promise.resolve(STORE_CFG)
            : k === 'earned_editions'
              ? Promise.resolve(earned)
              : real(k as never)) as never),
    );
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (STORE_DAY.getTime() - Date.now()) / DAY,
    );
    for (const c of SHARED_STATS) {
      before[c] = await h.connection
        .collection(c)
        .find({ itemCode: CODE })
        .toArray();
    }
    buyer = await h.auth('pc2_m21-ee-buyer');
    await signUp(h.connection, buyer); // TC-827: RG buys need a sign-up
    // Dev sign-ups get the dev default item set: the guest drops TRL-005.
    const field = FIELD_BY_TYPE.get(AssetType.DRIFT_TRAIL)!;
    const pull: Record<string, unknown> = {
      [field.own]: { assetId: catalogItem(CODE)!.assetId },
    };
    await h.connection
      .collection('player-inventory')
      .updateOne({ userId: oid(buyer) }, { $pull: pull as never });
    await h.redis.del(`playerInventoryData:user:mongo:${buyer.mongoId}`);
    await h.redis.delLangKeys(`playerInventoryData:user:${buyer.mongoId}`);
  }, 180000);

  afterAll(async () => {
    restore.forEach((s) => s.mockRestore());
    if (prevOffset === undefined) delete process.env.STORE_TIME_OFFSET_DAYS;
    else process.env.STORE_TIME_OFFSET_DAYS = prevOffset;
    if (prevTx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prevTx;
    if (!h) return;
    const ids = h.cleanup.getUserIds().map((id) => new Types.ObjectId(id));
    const db = h.connection;
    try {
      await Promise.all(
        [
          'store_orders',
          'store_players',
          'wallet_transactions',
          'rename_card_credits',
        ].map((c) => db.collection(c).deleteMany({ userId: { $in: ids } })),
      );
      // The shared TRL-005 view / purchase counters, exactly as before.
      for (const c of SHARED_STATS) {
        await db.collection(c).deleteMany({ itemCode: CODE });
        if (before[c]?.length) await db.collection(c).insertMany(before[c]);
      }
    } finally {
      await closeHarness(h);
    }
  }, 180000);

  it('empty by default: TRL-005 keeps its shelf price and STO-28 does not list it', async () => {
    earned = EARNED_EDITIONS_DEFAULTS;
    expect(await earnedCard(buyer)).toBeUndefined();
    const detail = await call(buyer, 'get', `/store/item/${CODE}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.state).toBe('buyable');
    expect(detail.body.data.card).toMatchObject({
      earnedEdition: false,
      priceRc: null,
      priceRg: 1000,
    });
  });

  it('listed at 7,500 RC: STO-28 and the detail show it RC only, Earned badge, same rarity, no deal', async () => {
    earned = { items: [{ item: CODE, price_rc: PRICE_RC }] };
    const want = {
      itemCode: CODE,
      rarity: 'epic',
      earnedEdition: true,
      priceRc: PRICE_RC,
      priceRg: null,
      listRg: null,
      deal: null,
    };
    expect(await earnedCard(buyer)).toMatchObject({ ...want, tag: 'EARNED' });
    const detail = await call(buyer, 'get', `/store/item/${CODE}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.state).toBe('buyable');
    expect(detail.body.data.card).toMatchObject(want);
  });

  it('an RG buy is refused (CURRENCY_NOT_ACCEPTED): nothing charged, no order', async () => {
    await credit(buyer, 'RG', 2000);
    const was = await balances(buyer);
    const quote = await call(buyer, 'post', '/store/quote', {
      itemCode: CODE,
      currency: 'RG',
    });
    expect(quote.status).toBe(400);
    expect(JSON.stringify(quote.body)).toContain('CURRENCY_NOT_ACCEPTED');
    const buy = await call(buyer, 'post', '/store/purchase', {
      itemCode: CODE,
      currency: 'RG',
      idempotencyKey: key('rg'),
    });
    expect(buy.status).toBe(400);
    expect(JSON.stringify(buy.body)).toContain('CURRENCY_NOT_ACCEPTED');
    expect(await balances(buyer)).toEqual(was);
    expect(await orders(buyer)).toHaveLength(0);
  });

  it('an RC buy: RC −7,500, RG untouched, owned; an Earned Edition order; a retry charges nothing', async () => {
    await credit(buyer, 'RC', PRICE_RC);
    const was = await balances(buyer);
    expect(was.rc).toBeGreaterThanOrEqual(PRICE_RC);

    const quote = await call(buyer, 'post', '/store/quote', {
      itemCode: CODE,
      currency: 'RC',
    });
    expect(quote.status).toBe(200);
    expect(quote.body.data).toMatchObject({
      currency: 'RC',
      price: PRICE_RC,
      listPrice: PRICE_RC,
      deal: null,
    });
    const k = key('rc');
    const buy = await call(buyer, 'post', '/store/purchase', {
      itemCode: CODE,
      currency: 'RC',
      idempotencyKey: k,
      quoteId: quote.body.data.quoteId,
    });
    expect(buy.status).toBe(200);
    expect(buy.body.data).toMatchObject({
      replay: false,
      itemCode: CODE,
      currency: 'RC',
      price: PRICE_RC,
      listPrice: PRICE_RC,
      deal: null,
    });
    expect(buy.body.data.balances).toMatchObject({
      rc: was.rc - PRICE_RC,
      rg: was.rg,
    });

    const inv = await call(buyer, 'get', '/inventory/user/items');
    expect(inv.status).toBe(200);
    expect(
      (
        inv.body.data.items as { itemCode: string | null; source: string }[]
      ).find((i) => i.itemCode === CODE)?.source,
    ).toBe('store');

    const rows = await orders(buyer);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      itemCode: CODE,
      currency: 'RC',
      price: PRICE_RC,
      deal: null,
      meta: { earnedEdition: true },
    });

    const again = await call(buyer, 'post', '/store/purchase', {
      itemCode: CODE,
      currency: 'RC',
      idempotencyKey: k,
    });
    expect(again.status).toBe(200);
    expect(again.body.data.replay).toBe(true);
    expect(await balances(buyer)).toEqual({
      rc: was.rc - PRICE_RC,
      rg: was.rg,
    });
    expect(await orders(buyer)).toHaveLength(1);

    // The order wrote one ledger row: an RC debit (a purchase never credits RC).
    const store = await h.connection
      .collection('wallet_transactions')
      .find({ userId: oid(buyer), referenceType: 'store_order' })
      .toArray();
    expect(store).toHaveLength(1);
    expect(store[0]).toMatchObject({
      currency: 'RC',
      direction: 'DEBIT',
      amount: PRICE_RC,
    });

    // Owned items leave STO-28.
    expect(await earnedCard(buyer)).toBeUndefined();
  });
});
