/**
 * M19 · Subscriptions (Falcon Vault, Royal Vault, Sultan's VIP Circle)
 * against the development Mongo with transactions on (as on the servers) and
 * the FAKE receipt validator (IAP_VALIDATOR=fake; NODE_ENV=test under Jest).
 * Time moves through ClockService.now (server) and the fake store's clock.
 *
 * - subscribe Royal → 750 RG once; a replay grants nothing; never RC;
 * - daily claims: banked days in one lump, idempotent, 30 claims per term
 *   (2,250 RG), the rest claimable after the term ended;
 * - renewal (RTDN push) → a new term + NT-005 renewal; grace keeps VIP;
 *   lapse → NT-005 lapse, VIP Name Frame reverts (VIP items after lapse);
 * - VIP: the season's member car (CAR-M01 + kit) and the VIP frame / title,
 *   `{vip_bonus_rg}` on a pack bought while VIP, the 2-hour plate window opens;
 * - R16 refund (RTDN voided push): a vault term takes back its RG (can go
 *   below 0, NT-039), a VIP term takes back its member car;
 * - LOB-06 card after a win; dismiss.
 * BF15 (Subscriptions #17–#19, NT-039 VIP, NT-004, NT-020):
 * - grace: the renewal grants nothing (no instant RG, claims bank, no
 *   receipt) until the payment goes through, then 750 once + the banked days;
 * - payment failed → account hold = lapse (NT-005), the unpaid renewal never
 *   pays, the paid term's banked RG stays claimable (#18);
 * - the daily job gives the member car on the season's first day to a VIP
 *   who joined before the season (once);
 * - a refunded VIP term → NT-039 "VIP refund" variant;
 * - NT-004 at 19:00 local / NT-020 at a VIP window start reach the send path.
 * Needs the m19MemberCars migration on the dev DB (CAR-M01 asset rows).
 * The guests and their rows are removed afterwards.
 *
 * Run: npx jest --config ./test/jest-e2e.json --runInBand m19-subscriptions
 */
// The 15-minute scheduler would tick on the mocked clock: the tests drive it.
process.env.NOTIF_SCHEDULER = 'off';
import request from 'supertest';
import { Types } from 'mongoose';
import {
  closeHarness,
  createE2eHarness,
  type E2eHarness,
  type GuestSession,
} from './utils/e2e-harness';
import { ClockService } from '../src/modules/clock/clock.service';
import { RECEIPT_VALIDATOR } from '../src/modules/iap/validators/receipt-validator';
import { FakeReceiptValidator } from '../src/modules/iap/validators/fake.validator';
import { VipStatusService } from '../src/modules/player-inventory/vip-status.service';
import { SubscriptionService } from '../src/modules/iap/subscription.service';
import { NotifSchedulerService } from '../src/modules/notif/notif-scheduler.service';
import { NotifSourcesRepository } from '../src/modules/notif/repositories/notif-sources.repository';
import {
  AuthProviderStatus,
  AuthType,
} from '../src/modules/user-auth-provider/schemas/user-auth-provider.schema';

const RUN = `m19e2e${Date.now()}`;
const DAY = 24 * 60 * 60 * 1000;

describe('M19 subscriptions (e2e, fake validator)', () => {
  let h: E2eHarness;
  let fake: FakeReceiptValidator;
  let clock: ClockService;
  let vipStatus: VipStatusService;
  let now: Date;
  let guest: GuestSession;
  let cap: GuestSession;
  let vip: GuestSession;
  const sessions: GuestSession[] = [];
  /** BF15: scheduler marks written on the mocked clock (removed afterwards). */
  const markKeys: RegExp[] = [];
  const prev = {
    tx: process.env.MONGO_TRANSACTIONS,
    validator: process.env.IAP_VALIDATOR,
  };

  const token = (tag: string, productId: string) =>
    `fake.${productId}.${RUN}${tag}`;
  const order = (tag: string, n = 0) =>
    FakeReceiptValidator.orderId(`${RUN}${tag}`, n);
  const call = (
    s: GuestSession,
    method: 'get' | 'post' | 'patch',
    url: string,
    body?: object,
  ) => {
    const r = request(h.server)[method](url).set(h.authHeader(s.accessToken));
    return body ? r.send(body) : r;
  };
  const subscribe = (
    s: GuestSession,
    productId: string,
    purchaseToken: string,
  ) =>
    call(s, 'post', '/iap/google/subscription/verify', {
      productId,
      purchaseToken,
    });
  const rgOf = async (s: GuestSession) =>
    (await call(s, 'get', '/wallet/balances')).body.data as {
      totalRc: number;
      totalRg: number;
    };
  const ledgerRc = (s: GuestSession, source: string) =>
    h.connection.collection('wallet_transactions').countDocuments({
      userId: new Types.ObjectId(s.mongoId),
      currency: 'RC',
      source,
    });
  const inboxOf = (s: GuestSession, type: string) =>
    h.connection
      .collection('inbox_messages')
      .find({ userId: new Types.ObjectId(s.mongoId), type })
      .toArray();
  const inv = (s: GuestSession) =>
    h.connection
      .collection('player-inventory')
      .findOne({ userId: new Types.ObjectId(s.mongoId) });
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
    return s;
  };
  const rtdn = (messageId: string, body: object) =>
    request(h.server)
      .post('/iap/google/rtdn')
      .send({
        message: {
          messageId: `${RUN}${messageId}`,
          data: Buffer.from(
            JSON.stringify({ version: '1.0', ...body }),
          ).toString('base64'),
        },
        subscription: 'projects/e2e/subscriptions/rtdn',
      });
  const setNow = (d: Date) => {
    now = d;
  };

  beforeAll(async () => {
    process.env.MONGO_TRANSACTIONS = 'true';
    process.env.IAP_VALIDATOR = 'fake';
    h = await createE2eHarness();
    fake = h.app.get<FakeReceiptValidator>(RECEIPT_VALIDATOR);
    clock = h.app.get(ClockService);
    vipStatus = h.app.get(VipStatusService);
    expect(fake.name).toBe('fake');
    // Season 1 = Jan 2027 (BF19 launch calendar; member car month); 10:00 Riyadh on Jan 1.
    now = new Date('2027-01-01T07:00:00Z');
    jest.spyOn(clock, 'now').mockImplementation(() => now);
    fake.now = () => now;
    guest = await newSession('m19-guest', false);
    cap = await newSession('m19-vault', true);
    vip = await newSession('m19-vip', true);
  }, 180000);

  afterAll(async () => {
    jest.restoreAllMocks();
    if (prev.tx === undefined) delete process.env.MONGO_TRANSACTIONS;
    else process.env.MONGO_TRANSACTIONS = prev.tx;
    if (prev.validator === undefined) delete process.env.IAP_VALIDATOR;
    else process.env.IAP_VALIDATOR = prev.validator;
    if (!h) return;
    const ids = sessions.map((s) => new Types.ObjectId(s.mongoId));
    await Promise.all([
      h.connection
        .collection('wallet_transactions')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('subscriptions')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('subscription_cards')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_purchases')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('inbox_messages')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('car_configs')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('iap_rtdn_events')
        .deleteMany({ messageId: { $regex: `^${RUN}` } }),
      h.connection
        .collection('notif_send_log')
        .deleteMany({ userId: { $in: ids } }),
      h.connection
        .collection('plate_reminders')
        .deleteMany({ userId: { $in: ids } }),
      markKeys.length
        ? h.connection
            .collection('notif_sched_marks')
            .deleteMany({ key: { $in: markKeys } })
        : Promise.resolve(),
    ]);
    await closeHarness(h);
  }, 120000);

  it('GET /iap/subscriptions: products without prices; the guest sees the link gate and cannot buy', async () => {
    const res = await call(guest, 'get', '/iap/subscriptions');
    expect(res.status).toBe(200);
    const d = res.body.data;
    expect(d.accountLinked).toBe(false);
    expect(
      (
        d.products as { kind: string; productId: string; totalRg: number }[]
      ).map((p) => [p.kind, p.productId, p.totalRg]),
    ).toEqual([
      ['falcon', 'falcon_vault', 700],
      ['royal', 'royal_vault', 2250],
      ['vip', 'vip', 0],
    ]);
    expect(JSON.stringify(d)).not.toMatch(/usd|4\.99|9\.99|14\.99/i);
    expect(d.vip).toMatchObject({
      active: false,
      season: 1,
      memberCar: { code: 'CAR-M01', kitCount: 6 },
    });
    expect(d.vip.perks).toEqual({
      rgPackBonusPct: 10,
      plateEarlyHours: 2,
      supportHours: 24,
    });
    const buy = await subscribe(
      guest,
      'royal_vault',
      token('g', 'royal_vault'),
    );
    expect(buy.status).toBe(403);
    expect(buy.body.code ?? buy.body.message?.code).toBeDefined();
  });

  it('Royal Vault: 750 RG once; a replay grants nothing; RC never moves', async () => {
    const before = await rgOf(cap);
    const t = token('r', 'royal_vault');
    const res = await subscribe(cap, 'royal_vault', t);
    expect(res.status).toBe(200);
    expect(res.body.data.holdings.royal).toMatchObject({
      active: true,
      claims: 30,
      claimed: 0,
      claimable: 1,
    });
    expect((await rgOf(cap)).totalRg).toBe(before.totalRg + 750);
    const again = await subscribe(cap, 'royal_vault', t);
    expect(again.status).toBe(200);
    expect((await rgOf(cap)).totalRg).toBe(before.totalRg + 750);
    expect((await rgOf(cap)).totalRc).toBe(before.totalRc);
    expect(await ledgerRc(cap, 'vault')).toBe(0);
    expect(await ledgerRc(cap, 'iap')).toBe(0);
    const receipts = await inboxOf(cap, 'receipt');
    expect(receipts.map((r) => r.template)).toContain('subscription');
  });

  it('LOB-05 claims: banked days in one lump, idempotent, 30 per term (2,250 RG)', async () => {
    const start = (await rgOf(cap)).totalRg;
    setNow(new Date(now.getTime() + 3 * DAY)); // day 4: 4 claims
    let v = (await call(cap, 'get', '/iap/vaults')).body.data.vaults;
    expect(v).toEqual([
      expect.objectContaining({
        kind: 'royal',
        readyClaims: 4,
        readyRg: 200,
        claimedToday: false,
      }),
    ]);
    const c1 = await call(cap, 'post', '/iap/vaults/claim', {});
    expect(c1.status).toBe(200);
    expect(c1.body.data.claimed).toEqual([
      { kind: 'royal', claims: 4, rg: 200 },
    ]);
    const twice = await call(cap, 'post', '/iap/vaults/claim', {});
    expect(twice.status).toBe(409);
    v = (await call(cap, 'get', '/iap/vaults')).body.data.vaults;
    expect(v[0]).toMatchObject({
      readyClaims: 0,
      claimed: 4,
      claimedToday: true,
    });
    // parallel claims a day later: one wins
    setNow(new Date(now.getTime() + DAY));
    const [a, b] = await Promise.all([
      call(cap, 'post', '/iap/vaults/claim', {}),
      call(cap, 'post', '/iap/vaults/claim', {}),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    // long after the term: the rest of the 30 in one claim, never more
    setNow(new Date('2027-02-20T09:00:00Z'));
    fake.setSubscription(token('r', 'royal_vault'), {
      state: 'expired',
      autoRenewing: false,
    });
    await rtdn('r-exp', {
      subscriptionNotification: {
        notificationType: 13,
        purchaseToken: token('r', 'royal_vault'),
      },
    });
    const rest = await call(cap, 'post', '/iap/vaults/claim', {});
    expect(rest.body.data.claimed).toEqual([
      { kind: 'royal', claims: 25, rg: 1250 },
    ]);
    expect((await call(cap, 'post', '/iap/vaults/claim', {})).status).toBe(409);
    expect((await rgOf(cap)).totalRg - start).toBe(1500); // 30 × 50 - the instant 750 counted before
    const lapse = await inboxOf(cap, 'subscription_lapse');
    expect(lapse).toHaveLength(1);
  });

  it('Falcon renewal by RTDN → new term (250 RG) + NT-005 renewal; refund → RG back (may go below 0) + NT-039', async () => {
    setNow(new Date('2027-02-20T10:00:00Z'));
    const t = token('f', 'falcon_vault');
    expect((await subscribe(cap, 'falcon_vault', t)).status).toBe(200);
    const afterBuy = (await rgOf(cap)).totalRg;
    setNow(new Date(now.getTime() + 7 * DAY + 60_000));
    fake.renewSubscription(t);
    expect(
      (
        await rtdn('f-renew', {
          subscriptionNotification: { notificationType: 2, purchaseToken: t },
        })
      ).status,
    ).toBe(204);
    expect((await rgOf(cap)).totalRg).toBe(afterBuy + 250);
    const renewals = await inboxOf(cap, 'subscription_renewal');
    expect(renewals).toHaveLength(1);
    expect(renewals[0].vars).toMatchObject({
      sku_name: 'Falcon Vault',
      term: '1 week',
      receipt_no: order('f', 1),
    });
    // spend it all, then the first term is refunded: its 250 come back off the balance
    await h.connection
      .collection('users')
      .updateOne(
        { _id: new Types.ObjectId(cap.mongoId) },
        { $set: { totalRg: 100 } },
      );
    await rtdn('f-void', {
      voidedPurchaseNotification: {
        purchaseToken: t,
        orderId: order('f', 0),
        productType: 1,
        refundType: 1,
      },
    });
    const refunds = await inboxOf(cap, 'refund');
    expect(refunds).toHaveLength(1);
    expect(refunds[0].template).toBe('rg_pack_negative');
    expect(refunds[0].vars).toMatchObject({
      pack_name: 'Falcon Vault',
      rg_amount: '250',
    });
    // the same push again changes nothing
    await rtdn('f-void2', {
      voidedPurchaseNotification: {
        purchaseToken: t,
        orderId: order('f', 0),
        productType: 1,
      },
    });
    expect(await inboxOf(cap, 'refund')).toHaveLength(1);
  });

  it('VIP: member car + kit, VIP frame / title; {vip_bonus_rg} on a pack; the plate window opens', async () => {
    setNow(new Date('2027-01-02T07:00:00Z')); // Season 1, month 1
    const t = token('v', 'vip');
    const res = await subscribe(vip, 'vip', t);
    expect(res.status).toBe(200);
    expect(res.body.data.vip).toMatchObject({
      active: true,
      memberCarOwned: true,
    });
    expect(await vipStatus.isActive(vip.mongoId)).toBe(true);
    const doc = await inv(vip);
    const owns = (field: string, id: number) =>
      ((doc?.[field] ?? []) as { assetId: number; source: string }[]).some(
        (x) => x.assetId === id && x.source === 'vip',
      );
    expect(owns('ownCarSkins', 801)).toBe(true);
    for (const [field, id] of [
      ['ownRims', 7011],
      ['ownUnderglows', 7012],
    ] as const) {
      if (doc?.[field]) expect(owns(field, id)).toBe(true);
    }
    expect(owns('ownNameFrames', 1023)).toBe(true);
    expect(owns('ownTitles', 1050)).toBe(true);
    expect(await inboxOf(vip, 'member_car')).toHaveLength(1);
    // no currency from VIP
    expect((await rgOf(vip)).totalRg).toBe(0);
    // +10 % on a pack bought while VIP (Sack 1,200 → 1,320; receipt {vip_bonus_rg} 120)
    const pack = await call(vip, 'post', '/iap/google/verify', {
      productId: 'rg_999',
      purchaseToken: `fake.rg_999.${RUN}vp`,
    });
    expect(pack.status).toBe(200);
    expect(pack.body.data).toMatchObject({
      rg: 1200,
      vipBonusRg: 120,
      rgGranted: 1320,
    });
    const receipt = (await inboxOf(vip, 'receipt')).find(
      (r) => r.template === 'rg_pack',
    );
    expect(receipt?.vars).toMatchObject({
      rg_amount: '1,320',
      bonus_rg: '191',
      vip_bonus_rg: '120',
    });
    // equip the VIP frame while a member
    const eq = await call(vip, 'patch', '/inventory/user/equip', {
      slot: 'nameFrame',
      assetId: 1023,
    });
    expect(eq.status).toBe(200);
  });

  it('grace keeps VIP; lapse → NT-005 lapse once, the VIP frame reverts (VIP items after lapse)', async () => {
    const t = token('v', 'vip');
    fake.setSubscription(t, { state: 'grace' });
    await rtdn('v-grace', {
      subscriptionNotification: { notificationType: 6, purchaseToken: t },
    });
    expect(await vipStatus.isActive(vip.mongoId)).toBe(true);
    fake.setSubscription(t, {
      state: 'expired',
      expiresAt: now,
      autoRenewing: false,
    });
    setNow(new Date(now.getTime() + 60_000));
    await rtdn('v-exp', {
      subscriptionNotification: { notificationType: 13, purchaseToken: t },
    });
    expect(await vipStatus.isActive(vip.mongoId)).toBe(false);
    const lapse = await inboxOf(vip, 'subscription_lapse');
    expect(lapse).toHaveLength(1);
    expect(lapse[0].vars).toMatchObject({
      lapse_effect: 'VIP frame and title are greyed out.',
    });
    const loadout = (await call(vip, 'get', '/inventory/user/loadout')).body
      .data;
    expect(loadout.vipActive).toBe(false);
    expect(loadout.identity.nameFrame).not.toBe(1023);
    // kept in the collection, greyed; the member car stays (#13)
    const doc = await inv(vip);
    expect(
      (doc?.ownNameFrames as { assetId: number }[]).some(
        (x) => x.assetId === 1023,
      ),
    ).toBe(true);
    expect(
      (doc?.ownCarSkins as { assetId: number }[]).some(
        (x) => x.assetId === 801,
      ),
    ).toBe(true);
    const eq = await call(vip, 'patch', '/inventory/user/equip', {
      slot: 'nameFrame',
      assetId: 1023,
    });
    expect(eq.status).toBe(403);
  });

  it('R16: a refunded VIP term takes back its member car + kit', async () => {
    const t = token('v', 'vip');
    await rtdn('v-void', {
      voidedPurchaseNotification: {
        purchaseToken: t,
        orderId: order('v', 0),
        productType: 1,
      },
    });
    const doc = await inv(vip);
    expect(
      ((doc?.ownCarSkins ?? []) as { assetId: number }[]).some(
        (x) => x.assetId === 801,
      ),
    ).toBe(false);
    expect(
      ((doc?.ownRims ?? []) as { assetId: number }[]).some(
        (x) => x.assetId === 7011,
      ),
    ).toBe(false);
    // frame / title stay (greyed)
    expect(
      ((doc?.ownNameFrames ?? []) as { assetId: number }[]).some(
        (x) => x.assetId === 1023,
      ),
    ).toBe(true);
    // BF15 · NT-039 "VIP refund" variant instead of variant A
    const refunds = await inboxOf(vip, 'refund');
    expect(refunds).toHaveLength(1);
    expect(refunds[0]).toMatchObject({
      template: 'vip',
      vars: { store: 'Google Play', order_id: order('v', 0) },
      deeplink: 'sultanx://store/vip',
    });
  });

  // ------------------------------------------------------------------ BF15

  const ledgerKeys = (s: GuestSession, prefix: string) =>
    h.connection.collection('wallet_transactions').countDocuments({
      userId: new Types.ObjectId(s.mongoId),
      idempotencyKey: { $regex: `^${prefix.replace(/\./g, '\\.')}` },
    });
  const vaultsOf = async (s: GuestSession) =>
    (await call(s, 'get', '/iap/vaults')).body.data.vaults as {
      kind: string;
      active: boolean;
      paymentPending: boolean;
      pendingClaims: number;
      pendingRg: number;
      readyClaims: number;
    }[];
  const notify = (tag: string, t: string, type: number) =>
    rtdn(tag, {
      subscriptionNotification: { notificationType: type, purchaseToken: t },
    });

  it('BF15 #19 grace: the Royal renewal grants nothing until paid (claims bank); paid → 750 once + the banked days in one claim', async () => {
    const g = await newSession('bf15-grace', true);
    setNow(new Date('2027-03-01T07:00:00Z'));
    const t = token('gr', 'royal_vault');
    expect((await subscribe(g, 'royal_vault', t)).status).toBe(200);
    // the first term ends 1 Apr; its 30 claims are taken after it
    setNow(new Date('2027-04-01T08:00:00Z'));
    expect((await call(g, 'post', '/iap/vaults/claim', {})).status).toBe(200);
    const base = (await rgOf(g)).totalRg; // 750 + 1,500
    expect(base).toBe(2250);
    // renewal payment fails: grace 7 days (RTDN IN_GRACE_PERIOD)
    fake.failRenewal(t, new Date('2027-04-08T07:00:00Z'));
    expect((await notify('gr-grace', t, 6)).status).toBe(204);
    setNow(new Date('2027-04-04T09:00:00Z'));
    let v = (await vaultsOf(g))[0];
    expect(v).toMatchObject({
      kind: 'royal',
      active: true,
      paymentPending: true,
      pendingClaims: 4,
      pendingRg: 200, // BF15b LOB-05d "Claims saved"
      readyClaims: 0,
    });
    expect((await call(g, 'post', '/iap/vaults/claim', {})).status).toBe(409);
    expect((await rgOf(g)).totalRg).toBe(base);
    expect(await inboxOf(g, 'subscription_renewal')).toHaveLength(0);
    // the payment goes through (RTDN RECOVERED): billing date kept, 1 May
    fake.setSubscription(t, {
      state: 'active',
      expiresAt: new Date('2027-05-01T07:00:00Z'),
    });
    expect((await notify('gr-recovered', t, 1)).status).toBe(204);
    expect((await rgOf(g)).totalRg).toBe(base + 750);
    expect(await ledgerKeys(g, `sub:instant:google:${order('gr', 1)}`)).toBe(1);
    expect(await inboxOf(g, 'subscription_renewal')).toHaveLength(1);
    v = (await vaultsOf(g))[0];
    expect(v).toMatchObject({ paymentPending: false, readyClaims: 4 });
    const claim = await call(g, 'post', '/iap/vaults/claim', {});
    expect(claim.body.data.claimed).toEqual([
      { kind: 'royal', claims: 4, rg: 200 },
    ]);
    // the store says paid again: nothing twice
    await notify('gr-renewed-again', t, 2);
    expect((await rgOf(g)).totalRg).toBe(base + 750 + 200);
    expect(await ledgerKeys(g, `sub:instant:google:${order('gr', 1)}`)).toBe(1);
  });

  it('BF15 #19 / #18: payment failed → account hold = lapse (NT-005 once); the unpaid renewal never pays; the paid week stays claimable', async () => {
    const f = await newSession('bf15-hold', true);
    setNow(new Date('2027-03-01T07:00:00Z'));
    const t = token('ho', 'falcon_vault');
    expect((await subscribe(f, 'falcon_vault', t)).status).toBe(200);
    setNow(new Date('2027-03-08T08:00:00Z'));
    fake.failRenewal(t, new Date('2027-03-11T07:00:00Z')); // Falcon grace 3 days
    await notify('ho-grace', t, 6);
    setNow(new Date('2027-03-11T08:00:00Z'));
    fake.setSubscription(t, { state: 'on_hold' });
    expect((await notify('ho-hold', t, 5)).status).toBe(204);
    expect(await inboxOf(f, 'subscription_lapse')).toHaveLength(1);
    const v = (await vaultsOf(f))[0];
    expect(v).toMatchObject({
      active: false,
      paymentPending: false,
      pendingClaims: 0,
      readyClaims: 6,
    });
    const claim = await call(f, 'post', '/iap/vaults/claim', {});
    expect(claim.body.data.claimed).toEqual([
      { kind: 'falcon', claims: 6, rg: 450 },
    ]);
    setNow(new Date('2027-03-20T08:00:00Z'));
    await notify('ho-hold2', t, 5);
    expect((await call(f, 'post', '/iap/vaults/claim', {})).status).toBe(409);
    expect((await rgOf(f)).totalRg).toBe(250 + 450);
    expect(await ledgerKeys(f, `sub:instant:google:${order('ho', 1)}`)).toBe(0);
    expect(await inboxOf(f, 'subscription_lapse')).toHaveLength(1);
  });

  it("BF15 #17: the daily job gives the member car on the season's first day to a VIP who joined before the season (once)", async () => {
    const early = await newSession('bf15-day1', true);
    setNow(new Date('2026-12-20T07:00:00Z')); // before Season 1
    const t = token('d1', 'vip');
    expect((await subscribe(early, 'vip', t)).status).toBe(200);
    const owns801 = async () =>
      (
        ((await inv(early))?.ownCarSkins ?? []) as {
          assetId: number;
          source: string;
        }[]
      ).some((x) => x.assetId === 801 && x.source === 'vip');
    expect(await owns801()).toBe(false);
    const job = h.app.get(SubscriptionService);
    setNow(new Date('2027-01-01T00:40:00Z')); // 03:40 Riyadh, Season 1 day 1
    await job.grantDueRewards();
    expect(await owns801()).toBe(true);
    expect(await inboxOf(early, 'member_car')).toHaveLength(1);
    setNow(new Date('2027-01-02T00:40:00Z'));
    await job.grantDueRewards();
    expect(await inboxOf(early, 'member_car')).toHaveLength(1);
    const sub = await h.connection
      .collection('subscriptions')
      .findOne({ purchaseToken: t });
    expect(
      (sub?.terms as { rewards: { kind: string; season: number }[] }[])[0]
        .rewards,
    ).toEqual([expect.objectContaining({ kind: 'car', season: 1 })]);
  });

  it("BF15 NT-004: at 19:00 local a vault holder with today's claim open goes through the send path (Copy A); a claimer is skipped", async () => {
    const n = await newSession('bf15-nt004', true);
    setNow(new Date('2027-06-01T07:00:00Z'));
    expect(
      (await subscribe(n, 'royal_vault', token('n4', 'royal_vault'))).status,
    ).toBe(200);
    setNow(new Date('2027-06-01T16:05:00Z')); // 19:05 Riyadh
    markKeys.push(/^nt004:2027-06-01:/);
    await h.app.get(NotifSchedulerService).vaultReminder();
    const log = await h.connection
      .collection('notif_send_log')
      .findOne({ userId: new Types.ObjectId(n.mongoId), nt: 'NT-004' });
    expect(log).toMatchObject({
      variant: 'A',
      category: 'monetization',
      triggerRef: 'vault:2027-06-01',
    });
    expect((await call(n, 'post', '/iap/vaults/claim', {})).status).toBe(200);
    const due = await h.app
      .get(SubscriptionService)
      .vaultReminders([n.mongoId], new Date('2027-06-01T16:10:00Z'));
    expect(due).toEqual([]);
    // BF15b copy B: two days later, 2 and 3 Jun unclaimed (1 earlier day banked) → "Banked note"
    setNow(new Date('2027-06-03T16:05:00Z'));
    markKeys.push(/^nt004:2027-06-03:/);
    await h.app.get(NotifSchedulerService).vaultReminder();
    expect(
      await h.connection.collection('notif_send_log').findOne({
        userId: new Types.ObjectId(n.mongoId),
        nt: 'NT-004',
        triggerRef: 'vault:2027-06-03',
      }),
    ).toMatchObject({ variant: 'B' });
  });

  it('BF15 NT-020: at a VIP window start a VIP with a plate interest goes through the send path; one without is skipped', async () => {
    const keen = await newSession('bf15-nt020a', true);
    const cold = await newSession('bf15-nt020b', true);
    setNow(new Date('2027-07-01T07:00:00Z'));
    for (const [s, tag] of [
      [keen, 'k2'],
      [cold, 'c2'],
    ] as const) {
      expect((await subscribe(s, 'vip', token(tag, 'vip'))).status).toBe(200);
    }
    // a Remind me (EV-031) is a plate interest signal; already "sent", so no sweep touches it
    await h.connection.collection('plate_reminders').insertOne({
      userId: new Types.ObjectId(keen.mongoId),
      target: 'auction',
      targetId: new Types.ObjectId(),
      opensAt: new Date('2027-07-01T17:00:00Z'),
      sentAt: new Date('2027-07-01T07:00:00Z'),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const start = new Date('2027-07-01T17:00:00Z');
    // no auction row is written to the shared dev DB: the window comes from a spy
    const spy = jest
      .spyOn(h.app.get(NotifSourcesRepository), 'vipWindowsOpen')
      .mockResolvedValue([
        {
          id: 'a1',
          plate: 'A 7',
          kind: 'crown',
          number: '7',
          startsAt: start,
          vipUntil: new Date(start.getTime() + 2 * 60 * 60 * 1000),
        },
      ]);
    markKeys.push(new RegExp(`^nt020:${start.getTime()}$`));
    setNow(new Date('2027-07-01T17:05:00Z'));
    await h.app.get(NotifSchedulerService).vipPlateWindow();
    spy.mockRestore();
    const logOf = (s: GuestSession) =>
      h.connection
        .collection('notif_send_log')
        .findOne({ userId: new Types.ObjectId(s.mongoId), nt: 'NT-020' });
    expect(await logOf(keen)).toMatchObject({
      variant: 'A',
      triggerRef: `vipwin:${start.getTime()}`,
    });
    expect(await logOf(cold)).toBeNull();
  });

  it('LOB-06: no card before Match 20 or after a loss; after a win from Match 20; dismiss = quiet', async () => {
    const users = h.connection.collection('users');
    const id = new Types.ObjectId(guest.mongoId);
    await users.updateOne(
      { _id: id },
      {
        $set: {
          completedMatches: 19,
          lastMatch: { matchId: 'w1', outcome: 'win', at: now },
        },
      },
    );
    expect(
      (await call(guest, 'get', '/iap/subscription-card')).body.data.show,
    ).toBe(false);
    await users.updateOne(
      { _id: id },
      {
        $set: {
          completedMatches: 20,
          lastMatch: { matchId: 'l1', outcome: 'loss', at: now },
        },
      },
    );
    expect(
      (await call(guest, 'get', '/iap/subscription-card')).body.data.show,
    ).toBe(false);
    await users.updateOne(
      { _id: id },
      { $set: { lastMatch: { matchId: 'w2', outcome: 'win', at: now } } },
    );
    const card = (await call(guest, 'get', '/iap/subscription-card')).body.data;
    expect(card).toMatchObject({ show: true, kind: 'vaults' });
    expect(card.products.map((p: { kind: string }) => p.kind)).toEqual([
      'falcon',
      'royal',
    ]);
    expect(
      (await call(guest, 'post', '/iap/subscription-card/dismiss')).status,
    ).toBe(200);
    await users.updateOne(
      { _id: id },
      { $set: { lastMatch: { matchId: 'w3', outcome: 'win', at: now } } },
    );
    expect(
      (await call(guest, 'get', '/iap/subscription-card')).body.data.show,
    ).toBe(false);
  });
});
