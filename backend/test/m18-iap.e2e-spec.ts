/**
 * M18 · Payments: RG packs through Google Play, against the development
 * Mongo with transactions on (as on the servers) and the FAKE receipt
 * validator (IAP_VALIDATOR=fake; NODE_ENV=test under Jest):
 * - a valid receipt → RG + the pack once; a replay of the same token →
 *   nothing; parallel verifies of one token → one grant;
 * - an invalid / cancelled / wrong-product receipt → refused, no RG;
 *   a pending payment → 409, nothing granted;
 * - an unlinked guest → 403 guest_must_link;
 * - a token used by another Captain → 409;
 * - a refund (RTDN push and the daily voided job) → RG taken back + Inbox
 *   `refund` note (NT-018); the same push twice changes nothing;
 * - RC never changes; no RC ledger row from `iap`;
 * - production refuses the fake validator.
 * The guests, their ledger rows, purchases and RTDN events are removed
 * afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand m18-iap
 */
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { IapService } from '../src/modules/iap/iap.service';
import { RECEIPT_VALIDATOR } from '../src/modules/iap/validators/receipt-validator';
import { FakeReceiptValidator } from '../src/modules/iap/validators/fake.validator';
import { createReceiptValidator } from '../src/modules/iap/validators/validator.factory';
import {
  AuthProviderStatus,
  AuthType,
} from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';
import { LedgerAsset } from '../src/modules/wallet/types/wallet.type';

const RUN = `m18e2e${Date.now()}`;

describe('M18 IAP RG packs (e2e, fake validator)', () => {
  let h: E2eHarness;
  let fake: FakeReceiptValidator;
  let iap: IapService;
  let guest: GuestSession;
  let cap: GuestSession;
  let other: GuestSession;
  const sessions: GuestSession[] = [];
  const rcStart = new Map<string, number>();
  const prev = {
    tx: process.env.MONGO_TRANSACTIONS,
    validator: process.env.IAP_VALIDATOR,
    testPurchases: process.env.IAP_ALLOW_TEST_PURCHASES,
  };

  const token = (tag: string, productId = 'rg_999', kind = 'fake') =>
    `${kind}.${productId}.${RUN}${tag}`;
  const call = (
    s: GuestSession,
    method: 'get' | 'post',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const verify = (
    s: GuestSession,
    purchaseToken: string,
    productId = 'rg_999',
  ) => call(s, 'post', '/iap/google/verify', { productId, purchaseToken });
  const balances = async (s: GuestSession) => {
    const res = await call(s, 'get', '/wallet/balances');
    expect(res.status).toBe(200);
    return {
      rc: res.body.data.totalRc as number,
      rg: res.body.data.totalRg as number,
    };
  };
  const ledger = (s: GuestSession, filter: object = {}) =>
    h.connection.collection('wallet_transactions').countDocuments({
      userId: new Types.ObjectId(s.mongoId),
      ...filter,
    });
  const link = (s: GuestSession) =>
    h.connection.collection('userAuthProviders').insertOne({
      userId: new Types.ObjectId(s.mongoId),
      authType: AuthType.GOOGLE,
      authId: `${RUN}-${s.mongoId}`,
      metaData: {},
      linkedAt: new Date(),
      status: AuthProviderStatus.ACTIVE,
    });
  const newSession = async (label: string, linked: boolean) => {
    const s = await h.auth(label);
    sessions.push(s);
    if (linked) await link(s);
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

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    process.env.IAP_VALIDATOR = 'fake';
    // As in Production; a developer's .env may allow test purchases.
    process.env.IAP_ALLOW_TEST_PURCHASES = 'false';
    h = await createE2eHarness();
    fake = h.app.get<FakeReceiptValidator>(RECEIPT_VALIDATOR);
    iap = h.app.get(IapService);
    expect(fake.name).toBe('fake');
    guest = await newSession('m18-guest', false);
    cap = await newSession('m18-captain', true);
    other = await newSession('m18-other', true);
  }, 180000);

  afterAll(async () => {
    if (prev.tx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prev.tx;
    if (prev.validator === undefined) delete process.env.IAP_VALIDATOR;
    else process.env.IAP_VALIDATOR = prev.validator;
    if (prev.testPurchases === undefined)
      delete process.env.IAP_ALLOW_TEST_PURCHASES;
    else process.env.IAP_ALLOW_TEST_PURCHASES = prev.testPurchases;
    if (!h) return;
    const ids = sessions.map((s) => new Types.ObjectId(s.mongoId));
    await Promise.all([
      h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_purchases')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_rtdn_events')
        .deleteMany({ messageId: { $regex: `^${RUN}` } }),
    ]);
    await closeHarness(h);
  }, 120000);

  it('GET /iap/packs: the six packs, no price; guest sees the link gate', async () => {
    const res = await call(guest, 'get', '/iap/packs');
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.accountLinked).toBe(false);
    expect(data.obfuscatedAccountId).toBeNull();
    expect(
      (data.packs as { name: string; rg: number; productId: string }[]).map(
        (p) => [p.name, p.rg, p.productId],
      ),
    ).toEqual([
      ['Handful', 100, 'rg_099'],
      ['Pouch', 550, 'rg_499'],
      ['Sack', 1200, 'rg_999'],
      ['Chest', 2600, 'rg_1999'],
      ['Hoard', 7000, 'rg_4999'],
      ['Treasury', 15000, 'rg_9999'],
    ]);
    expect(JSON.stringify(data)).not.toMatch(/usd/i);
    const mine = await call(cap, 'get', '/iap/packs');
    expect(mine.body.data.accountLinked).toBe(true);
    expect(mine.body.data.obfuscatedAccountId).toMatch(/^[0-9a-f]{64}$/);
  });

  it('an unlinked guest is blocked (403 guest_must_link), no RG', async () => {
    const before = await balances(guest);
    const res = await verify(guest, token('guest'));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('guest_must_link');
    expect(await balances(guest)).toEqual(before);
    expect(await ledger(guest, { currency: LedgerAsset.RG })).toBe(0);
  });

  it('a valid receipt grants RG once; a replay of the same token grants nothing', async () => {
    const before = await balances(cap);
    const t = token('a');
    const res = await verify(cap, t);
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      productId: 'rg_999',
      packId: 'sack',
      status: 'granted',
      rgGranted: 1200,
      replayed: false,
    });
    expect(res.body.data.balances).toEqual({
      rc: before.rc,
      rg: before.rg + 1200,
    });
    expect(await balances(cap)).toEqual({
      rc: before.rc,
      rg: before.rg + 1200,
    });
    expect(await ledger(cap, { currency: LedgerAsset.RG, source: 'iap' })).toBe(
      1,
    );
    expect(fake.acknowledged.has(t)).toBe(true);

    const again = await verify(cap, t);
    expect(again.status).toBe(200);
    expect(again.body.data).toMatchObject({ replayed: true, rgGranted: 1200 });
    expect(await balances(cap)).toEqual({
      rc: before.rc,
      rg: before.rg + 1200,
    });
    expect(await ledger(cap, { currency: LedgerAsset.RG, source: 'iap' })).toBe(
      1,
    );

    // NT-030 receipt in the Inbox.
    const inbox = await h.connection.collection('inbox_messages').findOne({
      userId: new Types.ObjectId(cap.mongoId),
      type: 'receipt',
      template: 'rg_pack',
    });
    expect(inbox?.nt).toBe('NT-030');
  });

  it('parallel verifies of one token grant once', async () => {
    const before = await balances(cap);
    const t = token('par', 'rg_099');
    const results = await Promise.all(
      [0, 1, 2].map(() => verify(cap, t, 'rg_099')),
    );
    const ok = results.filter((r) => r.status === 200);
    expect(ok.length).toBeGreaterThanOrEqual(1);
    results
      .filter((r) => r.status !== 200)
      .forEach((r) => {
        expect(r.status).toBe(409);
        expect(r.body.code).toBe('verify_busy');
      });
    expect((await balances(cap)).rg).toBe(before.rg + 100);
  });

  it('invalid, cancelled and wrong-product receipts are refused; pending pays nothing yet', async () => {
    const before = await balances(cap);
    const bad = await verify(cap, `garbage-${RUN}-token`);
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('purchase_invalid');
    const cancelled = await verify(cap, token('c', 'rg_999', 'fake-cancelled'));
    expect(cancelled.status).toBe(400);
    expect(cancelled.body.code).toBe('purchase_invalid');
    const wrong = await verify(cap, token('w', 'rg_099'), 'rg_999');
    expect(wrong.status).toBe(400);
    const unknown = await verify(cap, token('u', 'rg_0001'), 'rg_0001');
    expect(unknown.status).toBe(400);
    expect(unknown.body.code).toBe('unknown_product');
    const pending = await verify(cap, token('p', 'rg_999', 'fake-pending'));
    expect(pending.status).toBe(409);
    expect(pending.body.code).toBe('purchase_pending');
    const test = await verify(cap, token('t', 'rg_999', 'fake-test'));
    expect(test.status).toBe(400);
    expect(test.body.code).toBe('test_purchase_refused');
    // A client price or amount is never accepted.
    const extra = await call(cap, 'post', '/iap/google/verify', {
      productId: 'rg_999',
      purchaseToken: token('x'),
      rg: 99999,
    });
    expect(extra.status).toBe(400);
    expect(await balances(cap)).toEqual(before);
  });

  it('a token already used by another Captain is refused', async () => {
    const before = await balances(other);
    const res = await verify(other, token('a'));
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('token_used');
    expect(await balances(other)).toEqual(before);
  });

  it('refund via RTDN takes the RG back and writes the refund note (NT-018); a repeat changes nothing', async () => {
    const t = token('r1', 'rg_499');
    expect((await verify(other, t, 'rg_499')).status).toBe(200);
    const before = await balances(other);
    const push = await rtdn(`${RUN}-m1`, t);
    expect(push.status).toBe(204);
    expect(await balances(other)).toEqual({
      rc: before.rc,
      rg: before.rg - 550,
    });
    const row = await h.connection
      .collection('iap_purchases')
      .findOne({ purchaseToken: t });
    expect(row).toMatchObject({ status: 'refunded', clawbackRg: 550 });
    const note = await h.connection.collection('inbox_messages').findOne({
      userId: new Types.ObjectId(other.mongoId),
      type: 'refund',
    });
    // BF12: NT-039 (Notifications 2026-11-25), System, kept for the life of
    // the account (R19).
    expect(note).toMatchObject({
      nt: 'NT-039',
      template: 'rg_pack',
      category: 'system',
      retention: 'life',
      expiresAt: null,
    });
    // M18b copy variables (Ashish 2026-11-23).
    expect(note?.vars).toMatchObject({
      store: 'Google Play',
      rg_amount: '550',
    });

    expect((await rtdn(`${RUN}-m1`, t)).status).toBe(204);
    expect((await rtdn(`${RUN}-m2`, t)).status).toBe(204);
    expect(await balances(other)).toEqual({
      rc: before.rc,
      rg: before.rg - 550,
    });
    // The refunded token replays as refunded: no new RG.
    const again = await verify(other, t, 'rg_499');
    expect(again.body.data).toMatchObject({
      status: 'refunded',
      replayed: true,
    });
    expect((await balances(other)).rg).toBe(before.rg - 550);
  });

  it('refund via the daily voided-purchases job', async () => {
    const t = token('r2', 'rg_099');
    expect((await verify(other, t, 'rg_099')).status).toBe(200);
    const before = await balances(other);
    fake.voidToken(t);
    expect(
      await iap.reconcileVoided(new Date(Date.now() - 60_000)),
    ).toBeGreaterThanOrEqual(1);
    expect(await balances(other)).toEqual({
      rc: before.rc,
      rg: before.rg - 100,
    });
  });

  it('RC never changes; no RC ledger row from a purchase', async () => {
    for (const s of sessions) {
      expect((await balances(s)).rc).toBe(rcStart.get(s.mongoId));
      expect(await ledger(s, { currency: LedgerAsset.RC, source: 'iap' })).toBe(
        0,
      );
    }
  });

  it('production refuses the fake validator', () => {
    expect(() =>
      createReceiptValidator({
        IAP_VALIDATOR: 'fake',
        NODE_ENV: 'production',
      }),
    ).toThrow(/refused/);
    expect(() => createReceiptValidator({ IAP_VALIDATOR: 'fake' })).toThrow(
      /refused/,
    );
  });
});
