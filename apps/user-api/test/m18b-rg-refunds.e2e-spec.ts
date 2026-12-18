/**
 * M18b · Royal Gold refunds (Ashish 2026-11-23, decision
 * `docs/decisions/Decision_Ashish_RG_Refunds_2026-11-23.md`), against the
 * development Mongo with transactions on and the FAKE receipt validator
 * (IAP_VALIDATOR=fake; NODE_ENV=test under Jest):
 * - buy a pack → spend some RG → refund → the full RG is removed, the
 *   balance goes negative by what was spent; the items stay;
 * - while RG < 0 every RG spend (Store item, rental, Battle Pass, Plate,
 *   Rename Cards, Event Set) → 400 RG_NEGATIVE, nothing charged; RC spends
 *   still work;
 * - the next pack fills the gap first;
 * - 2 refunds within 90 days → review flag + admin audit row (no player change);
 * - the refund / receipt Inbox variables are filled; RC never changes from IAP.
 * The guests and their rows are removed afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand m18b-rg-refunds
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { RECEIPT_VALIDATOR } from '../src/modules/iap/validators/receipt-validator';
import { FakeReceiptValidator } from '../src/modules/iap/validators/fake.validator';
import {
  AuthProviderStatus,
  AuthType,
} from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
} from '../src/modules/wallet/types/wallet.type';
import { WalletService } from '../src/modules/wallet/wallet.service';
import { BattlePassService } from '../src/modules/battle-pass/battle-pass.service';
import { M17EventSetPurchase } from '../src/modules/live-events/live-events-purchase.adapter';
import { RemoteConfigService } from '../src/modules/config/config.service';
import { STORE_DEFAULTS } from '../src/modules/config/keys/store.schema';

const RUN = `m18be2e${Date.now()}`;
/** BP1 runs in February 2027 (January is S1). */
const IN_BP1 = new Date('2027-02-12T09:00:00Z');
/** A store day with the catalog open (as in the M17 e2e). */
const STORE_DAY = new Date('2027-02-20T08:00:00.000Z');
const DAY = 86_400_000;
const COUNTRIES = ['UAE', 'KSA', 'KWT', 'QAT', 'BHR', 'OMN'] as const;
const CODES = 'BCDEFGHJKLMNPRSTUVWXYZ'.split('');
const pick = <T>(xs: readonly T[]) => xs[Math.floor(Math.random() * xs.length)];
const digits = (n: number) =>
  String(Math.floor(10 ** (n - 1) + Math.random() * 9 * 10 ** (n - 1)));

type InboxRow = {
  type: string;
  nt: string | null;
  category: string;
  retention: string;
  deeplink: string | null;
  created_at: string;
  expires_at: string | null;
  title: string;
  body: string;
  vars: Record<string, unknown>;
};

describe('M18b RG refunds: negative balance, spend block, review flag (e2e)', () => {
  let h: E2eHarness;
  let fake: FakeReceiptValidator;
  let wallet: WalletService;
  let cap: GuestSession;
  let two: GuestSession;
  const sessions: GuestSession[] = [];
  const rcStart = new Map<string, number>();
  const prev = {
    tx: process.env.MONGO_TRANSACTIONS,
    validator: process.env.IAP_VALIDATOR,
    storeOffset: process.env.STORE_TIME_OFFSET_DAYS,
  };
  const restore: jest.SpyInstance[] = [];
  let seq = 0;

  const token = (tag: string, productId: string) =>
    `fake.${productId}.${RUN}${tag}`;
  const key = (tag: string) => `${RUN}-${tag}-${++seq}`;
  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const verify = (s: GuestSession, purchaseToken: string, productId: string) =>
    call(s, 'post', '/iap/google/verify', { productId, purchaseToken });
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    expect(res.status).toBe(200);
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const oid = (s: GuestSession) => new Types.ObjectId(s.mongoId);
  const link = (s: GuestSession) =>
    h.connection.collection('userAuthProviders').insertOne({
      userId: oid(s),
      authType: AuthType.GOOGLE,
      authId: `${RUN}-${s.mongoId}`,
      metaData: {},
      linkedAt: new Date(),
      status: AuthProviderStatus.ACTIVE,
    });
  const newSession = async (label: string) => {
    const s = await h.auth(label);
    sessions.push(s);
    await link(s);
    rcStart.set(s.mongoId, (await balances(s)).rc);
    return s;
  };
  const rtdn = (messageId: string, purchaseToken: string) =>
    request(h.server)
      .post('/iap/google/rtdn')
      .send({
        message: {
          messageId,
          data: Buffer.from(
            JSON.stringify({
              version: '1.0',
              voidedPurchaseNotification: {
                purchaseToken,
                orderId: 'GPA.e2e',
                productType: 2,
                refundType: 1,
              },
            }),
          ).toString('base64'),
        },
        subscription: 'projects/e2e/subscriptions/rtdn',
      });
  const inbox = async (s: GuestSession, type: string) => {
    const res = await call(s, 'get', '/v1/notif/inbox?limit=50');
    expect(res.status).toBe(200);
    return (res.body.data as InboxRow[]).filter((m) => m.type === type);
  };
  const rgOrders = (s: GuestSession) =>
    h.connection
      .collection('store_orders')
      .countDocuments({ userId: oid(s), currency: 'RG' });
  const credit = (s: GuestSession, currency: 'RC' | 'RG', amount: number) =>
    wallet.applyCredit({
      userId: s.mongoId,
      currency: WalletCurrency[currency],
      amount,
      source: WalletSource.ADMIN,
      referenceType: 'm18b_e2e',
      idempotencyKey: `${RUN}:${s.mongoId}:${currency}:${++seq}`,
    });
  const expectRgNegative = (res: request.Response, label: string) => {
    expect({ label, status: res.status, code: res.body.code }).toEqual({
      label,
      status: 400,
      code: 'RG_NEGATIVE',
    });
  };

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    process.env.IAP_VALIDATOR = 'fake';
    h = await createE2eHarness();
    fake = h.app.get<FakeReceiptValidator>(RECEIPT_VALIDATOR);
    wallet = h.app.get(WalletService);
    expect(fake.name).toBe('fake');
    // Store time and the `store` config as in the M17 e2e (in-process only).
    const config = h.app.get(RemoteConfigService);
    const real = config.get.bind(config);
    const storeCfg = {
      ...STORE_DEFAULTS,
      daily_deal: { ...STORE_DEFAULTS.daily_deal, enabled: false },
    };
    restore.push(
      jest
        .spyOn(config, 'get')
        .mockImplementation(((k: string) =>
          k === 'store'
            ? Promise.resolve(storeCfg)
            : real(k as never)) as never),
    );
    process.env.STORE_TIME_OFFSET_DAYS = String(
      (STORE_DAY.getTime() - Date.now()) / DAY,
    );
    cap = await newSession('m18b-captain');
    two = await newSession('m18b-two');
  }, 180000);

  afterAll(async () => {
    if (prev.tx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prev.tx;
    if (prev.validator === undefined) delete process.env.IAP_VALIDATOR;
    else process.env.IAP_VALIDATOR = prev.validator;
    if (prev.storeOffset === undefined)
      delete process.env.STORE_TIME_OFFSET_DAYS;
    else process.env.STORE_TIME_OFFSET_DAYS = prev.storeOffset;
    restore.forEach((s) => s.mockRestore());
    if (!h) return;
    const ids = sessions.map(oid);
    await Promise.all([
      h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_purchases')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_review_flags')
        .deleteMany({ userId: { $in: ids } }),
      h.connection.collection('admin_audit_log').deleteMany({
        target: { $in: sessions.map((s) => `iap_review:${s.mongoId}`) },
      }),
      h.connection
        .collection('iap_rtdn_events')
        .deleteMany({ messageId: { $regex: `^${RUN}` } }),
    ]);
    await closeHarness(h);
  }, 120000);

  it('refund after spending: the full RG is removed, the balance goes negative; the items stay', async () => {
    const start = await balances(cap);
    expect(start.rg).toBe(0);
    const t = token('pouch', 'rg_499');
    expect((await verify(cap, t, 'rg_499')).status).toBe(200);
    expect((await balances(cap)).rg).toBe(550);

    // Spend 250 RG on one Rename Card (M21, through the M17 pipeline).
    const cardsBefore = (await call(cap, 'get', '/rename-cards')).body.data
      .rename_cards as number;
    const buy = await call(cap, 'post', '/rename-cards/purchase', {
      cards: 1,
      idempotencyKey: key('card'),
    });
    expect(buy.status).toBe(200);
    expect((await balances(cap)).rg).toBe(300);

    expect((await rtdn(`${RUN}-r1`, t)).status).toBe(204);
    expect(await balances(cap)).toEqual({ rc: start.rc, rg: -250 });
    // The same push again changes nothing.
    expect((await rtdn(`${RUN}-r1`, t)).status).toBe(204);
    expect((await rtdn(`${RUN}-r1b`, t)).status).toBe(204);
    expect((await balances(cap)).rg).toBe(-250);

    const row = await h.connection
      .collection('iap_purchases')
      .findOne({ purchaseToken: t });
    expect(row).toMatchObject({ status: 'refunded', clawbackRg: 550 });
    expect(row?.owedRg).toBeUndefined();
    const debit = await h.connection.collection('wallet_transactions').findOne({
      userId: oid(cap),
      referenceType: 'iap_refund',
    });
    expect(debit).toMatchObject({
      currency: 'RG',
      direction: 'DEBIT',
      amount: 550,
      source: 'iap',
      balanceBefore: 300,
      balanceAfter: -250,
    });

    // No clawback: the card stays.
    expect(
      (await call(cap, 'get', '/rename-cards')).body.data.rename_cards,
    ).toBe(cardsBefore + 1);

    // NT-039 (BF12: Notifications 2026-11-25) with the GDD copy + the
    // negative-balance line; System, kept for the life of the account (R19),
    // "View balance" → store/rg.
    const [note] = await inbox(cap, 'refund');
    expect(note).toMatchObject({
      nt: 'NT-039',
      category: 'system',
      retention: 'life',
      expires_at: null,
      deeplink: 'sultanx://store/rg',
    });
    expect(note.title).toBe('Purchase refunded');
    expect(note.body).toBe(
      'Google Play refunded your Pouch. 550 RG has been removed from your balance. Your balance is now -250 RG. Your next Royal Gold purchase covers this first.',
    );
    expect(note.vars).toMatchObject({
      store: 'Google Play',
      rg_amount: '550',
      balance_rg: '-250',
    });
  });

  it('while RG < 0 every RG spend is refused (RG_NEGATIVE), nothing charged', async () => {
    const before = await balances(cap);
    expect(before.rg).toBe(-250);
    const ordersBefore = await rgOrders(cap);

    // Store item (M17).
    expectRgNegative(
      await call(cap, 'post', '/store/purchase', {
        itemCode: 'UGL-005',
        currency: 'RG',
        idempotencyKey: key('item'),
      }),
      'store item',
    );

    // Rental (G07): the first rentable store car answers RG_NEGATIVE.
    const cat = await call(cap, 'get', '/store/catalog?sort=price_asc');
    expect(cat.status).toBe(200);
    const cars = cat.body.data.cars as { itemCode: string }[];
    let rented: request.Response | null = null;
    for (const car of cars) {
      const res = await call(cap, 'post', '/store/rentals', {
        carCode: car.itemCode,
        days: 1,
        idempotencyKey: key('rent'),
      });
      if (res.body.code === 'NOT_RENTABLE' || res.body.code === 'ALREADY_OWNED')
        continue;
      rented = res;
      break;
    }
    expect(rented).not.toBeNull();
    expectRgNegative(rented!, 'rental');

    // Battle Pass Premium (M23), inside BP1.
    const bp = jest
      .spyOn(h.app.get(BattlePassService), 'now')
      .mockReturnValue(IN_BP1);
    try {
      expectRgNegative(
        await call(cap, 'post', '/battle-pass/premium', {
          passId: 'BP1',
          idempotencyKey: key('bp'),
        }),
        'battle pass',
      );
    } finally {
      bp.mockRestore();
    }

    // Plate (M20) in RG.
    let plate: { country: string; code: string; number: string } | null = null;
    for (let i = 0; i < 20 && !plate; i++) {
      const q = {
        country: pick(COUNTRIES),
        code: pick(CODES),
        number: digits(5),
      };
      const res = await call(
        cap,
        'get',
        `/plates/search?country=${q.country}&code=${q.code}&number=${q.number}`,
      );
      if (res.body.data?.plate?.status === 'available') plate = q;
    }
    expect(plate).not.toBeNull();
    expectRgNegative(
      await call(cap, 'post', '/plates/buy', {
        ...plate!,
        currency: 'RG',
        idempotencyKey: key('plate'),
      }),
      'plate',
    );

    // Rename Cards (M21).
    expectRgNegative(
      await call(cap, 'post', '/rename-cards/purchase', {
        cards: 1,
        idempotencyKey: key('card2'),
      }),
      'rename cards',
    );

    // Event Set (M24): the M17 seam its route calls.
    const apply = jest.fn(() => Promise.resolve());
    await expect(
      h.app.get(M17EventSetPurchase).spend(
        {
          userId: cap.mongoId,
          eventId: `${RUN}-event`,
          bundleId: 'BND-999',
          items: [],
          rg: 100,
          listRg: 100,
          at: new Date(),
          sku: `event_set:${RUN}-event:BND-999`,
          idempotencyKey: key('set'),
        },
        apply,
      ),
    ).rejects.toMatchObject({ response: { code: 'RG_NEGATIVE' } });
    expect(apply).not.toHaveBeenCalled();

    expect(await balances(cap)).toEqual(before);
    expect(await rgOrders(cap)).toBe(ordersBefore);
  });

  it('RC spends still work while RG < 0', async () => {
    const list = await call(
      cap,
      'get',
      '/store/souk/accessories?type=rim&currency=RC&sort=price_asc',
    );
    expect(list.status).toBe(200);
    const pickRc = (
      list.body.data.items as { itemCode: string; priceRc: number }[]
    )[0];
    await credit(cap, 'RC', pickRc.priceRc);
    const before = await balances(cap);
    const quote = await call(cap, 'post', '/store/quote', {
      itemCode: pickRc.itemCode,
      currency: 'RC',
    });
    expect(quote.status).toBe(200);
    const buy = await call(cap, 'post', '/store/purchase', {
      itemCode: pickRc.itemCode,
      currency: 'RC',
      idempotencyKey: key('rc'),
      quoteId: quote.body.data.quoteId,
    });
    expect(buy.status).toBe(200);
    expect(await balances(cap)).toEqual({
      rc: before.rc - pickRc.priceRc,
      rg: -250,
    });
    rcStart.set(cap.mongoId, before.rc - pickRc.priceRc);
  });

  it('the next pack fills the gap first; receipt variables are filled', async () => {
    // 100 RG on -250 → -150: still below zero, still blocked.
    const small = token('handful', 'rg_099');
    const r1 = await verify(cap, small, 'rg_099');
    expect(r1.status).toBe(200);
    expect(r1.body.data.balances.rg).toBe(-150);
    expectRgNegative(
      await call(cap, 'post', '/rename-cards/purchase', {
        cards: 1,
        idempotencyKey: key('card3'),
      }),
      'still negative',
    );

    // 1,200 RG on -150 → 1,050: spending opens again.
    const sack = token('sack', 'rg_999');
    const r2 = await verify(cap, sack, 'rg_999');
    expect(r2.status).toBe(200);
    expect(r2.body.data.balances.rg).toBe(1050);
    const card = await call(cap, 'post', '/rename-cards/purchase', {
      cards: 1,
      idempotencyKey: key('card4'),
    });
    expect(card.status).toBe(200);
    expect((await balances(cap)).rg).toBe(800);

    // Receipt (NT-030) variables, Currency System #7 (GDD 2026-11-25):
    // bonus_rg = the pack's own Bonus RG, vip_bonus_rg = the VIP +10 %.
    const receipts = await h.connection
      .collection('inbox_messages')
      .find({ userId: oid(cap), type: 'receipt', template: 'rg_pack' })
      .toArray();
    const byPrice = (p: string) =>
      receipts.find((m) => (m.vars as { price?: string }).price === p)?.vars;
    expect(byPrice('$0.99')).toMatchObject({
      pack_name: { en: 'Handful' },
      rg_amount: '100',
      bonus_rg: '0',
      vip_bonus_rg: '0',
      store: 'Google Play',
      order_id: `FAKE.${RUN}handful`,
      balance_rg: '-150',
    });
    expect(byPrice('$9.99')).toMatchObject({
      pack_name: { en: 'Sack' },
      rg_amount: '1,200',
      bonus_rg: '191',
      vip_bonus_rg: '0',
      store: 'Google Play',
      order_id: `FAKE.${RUN}sack`,
      balance_rg: '1,050',
    });
    expect(
      new Date(byPrice('$9.99')!.date as string).getTime(),
    ).toBeGreaterThan(Date.now() - 10 * 60_000);
  });

  it('2 refunds within 90 days flag the account for review (flag + audit row); 1 does not', async () => {
    const a = token('two-a', 'rg_099');
    const b = token('two-b', 'rg_099');
    expect((await verify(two, a, 'rg_099')).status).toBe(200);
    expect((await verify(two, b, 'rg_099')).status).toBe(200);
    const flags = h.connection.collection('iap_review_flags');

    expect((await rtdn(`${RUN}-t1`, a)).status).toBe(204);
    expect(await flags.findOne({ userId: oid(two) })).toBeNull();
    // A balance at zero after the refund: the plain copy, no negative line.
    const [first] = await inbox(two, 'refund');
    expect(first.body).toBe(
      'Google Play refunded your Handful. 100 RG has been removed from your balance.',
    );

    expect((await rtdn(`${RUN}-t2`, b)).status).toBe(204);
    const flag = await flags.findOne({ userId: oid(two) });
    expect(flag).toMatchObject({
      status: 'open',
      reason: 'refunds_90d',
      refunds90d: 2,
    });
    expect((flag?.purchaseIds as unknown[]).length).toBe(2);
    const audit = await h.connection
      .collection('admin_audit_log')
      .findOne({ target: `iap_review:${two.mongoId}` });
    expect(audit).toMatchObject({ role: 'SYSTEM', source: 'service' });
    expect(audit?.after).toMatchObject({ status: 'open', refunds_90d: 2 });

    // Nothing player-facing; the review list is staff only.
    const res = await call(two, 'get', '/iap/admin/review-flags');
    expect(res.status).toBe(403);
    expect((await balances(two)).rg).toBe(0);
    // The first Captain has 1 refund only: not flagged.
    expect(await flags.findOne({ userId: oid(cap) })).toBeNull();
  });

  it('RC never changes from IAP; no RC ledger row from a purchase or refund', async () => {
    for (const s of sessions) {
      expect((await balances(s)).rc).toBe(rcStart.get(s.mongoId));
      expect(
        await h.connection.collection('wallet_transactions').countDocuments({
          userId: oid(s),
          currency: LedgerAsset.RC,
          source: 'iap',
        }),
      ).toBe(0);
    }
  });
});
