import { Logger } from '@nestjs/common';
import { Types } from 'mongoose';
import { IAP_DEFAULTS } from '../config/keys/iap.schema';
import { PLATES_DEFAULTS } from '../config/keys/plates.schema';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import {
  SUBSCRIPTIONS_DEFAULTS,
  subscriptionsSchema,
} from '../config/keys/subscriptions.schema';
import { InboxMessageType } from '../inbox/types/inbox.types';
import { AuthType } from '../user-auth-provider/schemas/user-auth-provider.schema';
import {
  LedgerAsset,
  WalletCurrency,
  WalletSource,
} from '../wallet/types/wallet.type';
import { IapPlatform } from './schemas/iap-purchase.schema';
import {
  SubscriptionState,
  type Subscription,
  type SubscriptionTerm,
} from './schemas/subscription.schema';
import type { SubscriptionRow } from './repositories/subscription.repository';
import { SubscriptionService } from './subscription.service';
import { FakeReceiptValidator } from './validators/fake.validator';

const USER = new Types.ObjectId().toHexString();
const day = (d: string, hh = 12) =>
  new Date(`${d}T${String(hh).padStart(2, '0')}:00:00+03:00`);

/** In-memory stand-in for SubscriptionRepository (the methods the service uses). */
function memRepo() {
  const rows: SubscriptionRow[] = [];
  const byId = (id: string) => rows.find((r) => String(r._id) === String(id));
  const copy = <T>(x: T): T =>
    x
      ? (JSON.parse(JSON.stringify(x), (k, v: unknown) =>
          typeof v === 'string' && /^\d{4}-\d\d-\d\dT/.test(v)
            ? new Date(v)
            : v,
        ) as T)
      : x;
  return {
    rows,
    findByToken: jest.fn((_p: IapPlatform, t: string) =>
      Promise.resolve(copy(rows.find((r) => r.purchaseToken === t) ?? null)),
    ),
    findById: jest.fn((id: string) => Promise.resolve(copy(byId(id) ?? null))),
    findByUser: jest.fn((u: string, kinds?: string[]) =>
      Promise.resolve(
        copy(
          rows.filter(
            (r) => String(r.userId) === u && (!kinds || kinds.includes(r.kind)),
          ),
        ),
      ),
    ),
    findByOrderId: jest.fn((o: string) =>
      Promise.resolve(
        copy(rows.find((r) => r.terms.some((t) => t.orderId === o)) ?? null),
      ),
    ),
    hasEntitled: jest.fn((u: string, kind: string, now: Date) =>
      Promise.resolve(
        rows.some(
          (r) =>
            String(r.userId) === u &&
            r.kind === kind &&
            !r.replacedByToken &&
            [
              SubscriptionState.ACTIVE,
              SubscriptionState.CANCELED,
              SubscriptionState.GRACE,
            ].includes(r.state) &&
            r.expiresAt > now,
        ),
      ),
    ),
    upsertState: jest.fn((d: Record<string, unknown>) => {
      let r = rows.find((x) => x.purchaseToken === d.purchaseToken);
      if (!r) {
        r = {
          _id: new Types.ObjectId(),
          userId: new Types.ObjectId(d.userId as string),
          platform: d.platform,
          purchaseToken: d.purchaseToken,
          startedAt: d.startedAt,
          terms: [],
        } as unknown as SubscriptionRow;
        rows.push(r);
      }
      const {
        userId: _u,
        platform: _p,
        purchaseToken: _t,
        startedAt: _s,
        ...rest
      } = d;
      Object.assign(r, rest);
      return Promise.resolve(copy(r));
    }),
    update: jest.fn((id: string, patch: Partial<Subscription>) => {
      Object.assign(byId(id)!, patch);
      return Promise.resolve(copy(byId(id)!));
    }),
    unset: jest.fn((id: string, f: string[]) => {
      for (const k of f)
        delete (byId(id) as unknown as Record<string, unknown>)[k];
      return Promise.resolve();
    }),
    addTerm: jest.fn((id: string, t: SubscriptionTerm, at?: number) => {
      const r = byId(id)!;
      if (r.terms.some((x) => x.orderId === t.orderId))
        return Promise.resolve(null);
      r.terms.splice(at ?? r.terms.length, 0, copy(t));
      return Promise.resolve(copy(r));
    }),
    closeOrder: jest.fn((id: string, o: string) => {
      const r = byId(id)!;
      r.closedOrders = [...new Set([...(r.closedOrders ?? []), o])];
      return Promise.resolve();
    }),
    findOrdersUnchecked: jest.fn((endedAfter: Date) =>
      Promise.resolve(
        copy(
          rows.filter((r) => !r.ordersCheckedAt && r.expiresAt >= endedAfter),
        ),
      ),
    ),
    setTermFields: jest.fn(
      (id: string, o: string, f: Partial<SubscriptionTerm>) => {
        Object.assign(
          byId(id)!.terms.find((t) => t.orderId === o)!,
          f,
        );
        return Promise.resolve();
      },
    ),
    advanceClaimed: jest.fn(
      (id: string, o: string, from: number, to: number, at: Date) => {
        const t = byId(id)!.terms.find((x) => x.orderId === o)!;
        if (t.claimed !== from) return Promise.resolve(false);
        t.claimed = to;
        t.lastClaimAt = at;
        return Promise.resolve(true);
      },
    ),
    findStale: jest.fn(() => Promise.resolve([])),
    findEntitledVip: jest.fn(() => Promise.resolve([])),
    findByUsers: jest.fn((us: string[], kinds: string[]) =>
      Promise.resolve(
        copy(
          rows.filter(
            (r) => us.includes(String(r.userId)) && kinds.includes(r.kind),
          ),
        ),
      ),
    ),
    userPage: jest.fn(() => Promise.resolve([] as string[])),
  };
}

function setup(opts: { testAccount?: boolean } = {}) {
  const now = { t: day('2026-12-01', 10) };
  const repo = memRepo();
  const fake = new FakeReceiptValidator(() => true);
  fake.now = () => now.t;
  const keys = new Map<
    string,
    { amount: number; source: string; asset: string }
  >();
  let rg = 0;
  const wallet = {
    grant: jest.fn(
      (p: {
        idempotencyKey: string;
        amount: number;
        source: string;
        asset: string;
      }) => {
        const replay = keys.has(p.idempotencyKey);
        if (!replay) {
          keys.set(p.idempotencyKey, p);
          rg += p.amount;
        }
        return Promise.resolve({
          transactionId: p.idempotencyKey,
          asset: p.asset,
          base: p.amount,
          granted: replay ? 0 : p.amount,
          prosperityIndex: null,
          idempotentReplay: replay,
        });
      },
    ),
    clawbackRg: jest.fn((p: { amount: number }) => {
      rg -= p.amount;
      return Promise.resolve({ balanceAfter: rg });
    }),
    getBalances: jest.fn(() =>
      Promise.resolve({ data: { totalRc: 15, totalRg: rg } }),
    ),
    afterGrantCommit: jest.fn(() => Promise.resolve()),
  };
  const config = {
    get: jest.fn((k: string) =>
      Promise.resolve(
        (
          {
            subscriptions: SUBSCRIPTIONS_DEFAULTS,
            iap: IAP_DEFAULTS,
            plates: PLATES_DEFAULTS,
            season_calendar: SEASON_CALENDAR_DEFAULTS,
          } as Record<string, unknown>
        )[k],
      ),
    ),
  };
  const linked = { v: true };
  const providers = {
    findActiveByUserId: jest.fn(() =>
      Promise.resolve([
        { authType: linked.v ? AuthType.GOOGLE : AuthType.GUEST },
      ]),
    ),
  };
  const store = { country: null as string | null };
  const users = {
    getPlayerIdByUserId: jest.fn(() => Promise.resolve('1234567890')),
    findByIdFullDoc: jest.fn(() =>
      Promise.resolve({
        completedMatches: 25,
        lastMatch: { matchId: 'm9', outcome: 'win' },
        storeCountry: store.country,
      }),
    ),
    findLeanById: jest.fn(() =>
      Promise.resolve({ storeCountry: store.country }),
    ),
    setStoreCountry: jest.fn((_u: string, c: string) => {
      const changed = store.country !== c;
      store.country = c;
      return Promise.resolve(changed);
    }),
  };
  const inbox = { write: jest.fn(() => Promise.resolve()) };
  const notif = { push: jest.fn(() => Promise.resolve()) };
  const analytics = { emit: jest.fn() };
  const redis = {
    tryLock: jest.fn(() => Promise.resolve(true)),
    unlock: jest.fn(() => Promise.resolve(true)),
  };
  const clock = { now: () => now.t };
  const rewards = {
    grantDue: jest.fn(() => Promise.resolve(true)),
    revokeTerm: jest.fn(() => Promise.resolve()),
  };
  const garage = { revertVipLapse: jest.fn(() => Promise.resolve(true)) };
  const inventory = {
    findByUserIdMongoDoc: jest.fn(() => Promise.resolve({})),
    refreshCaches: jest.fn(() => Promise.resolve()),
    ownedSnapshot: jest.fn(() => Promise.resolve({ ownCarSkins: [] })),
  };
  const cardRows = new Map<string, Record<string, unknown>>();
  const cards = {
    find: jest.fn((u: string) => Promise.resolve(cardRows.get(u) ?? null)),
    upsert: jest.fn((u: string, p: Record<string, unknown>) => {
      cardRows.set(u, {
        shownAt: null,
        shownForMatchId: null,
        lastKind: null,
        dismissedUntil: null,
        ...cardRows.get(u),
        ...p,
      });
      return Promise.resolve(cardRows.get(u));
    }),
  };
  const scheduler = { setSubscriptionAudience: jest.fn() };
  const svc = new SubscriptionService(
    {} as never,
    repo as never,
    cards as never,
    fake,
    config as never,
    wallet as never,
    providers as never,
    users as never,
    inbox as never,
    notif as never,
    analytics as never,
    redis as never,
    clock as never,
    rewards as never,
    garage as never,
    inventory as never,
    scheduler as never,
    undefined,
    // M26d: the test-account lookup.
    {
      isTest: jest.fn(() => Promise.resolve(opts.testAccount === true)),
    } as never,
  );
  return {
    config,
    scheduler,
    svc,
    repo,
    fake,
    wallet,
    inbox,
    notif,
    rewards,
    garage,
    now,
    linked,
    keys,
    analytics,
    cards,
    users,
    store,
    rg: () => rg,
  };
}

const verify = (svc: SubscriptionService, productId: string, token: string) =>
  svc.verifyGoogle(USER, { productId, purchaseToken: token });

describe('M19 SubscriptionService', () => {
  beforeEach(() => delete process.env.MONGO_TRANSACTIONS);

  it('Royal Vault: subscribe → 750 RG once (ledger source vault, RG only); a replay grants nothing', async () => {
    const { svc, wallet, repo, inbox } = setup();
    const { data } = await verify(
      svc,
      'royal_vault',
      'fake.royal_vault.r1aaaa',
    );
    expect(wallet.grant).toHaveBeenCalledTimes(1);
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        asset: LedgerAsset.RG,
        amount: 750,
        source: WalletSource.VAULT,
        idempotencyKey: 'sub:instant:google:FAKE.r1aaaa',
      }),
    );
    expect(data.holdings.royal).toMatchObject({
      active: true,
      claims: 30,
      claimed: 0,
      claimable: 1,
    });
    // NT-030 receipt for the first term
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.RECEIPT,
        template: 'subscription',
      }),
    );
    await verify(svc, 'royal_vault', 'fake.royal_vault.r1aaaa');
    expect(wallet.grant).toHaveBeenCalledTimes(1);
    expect(repo.rows[0].terms).toHaveLength(1);
    // never RC
    for (const c of wallet.grant.mock.calls)
      expect(c[0].asset).toBe(LedgerAsset.RG);
  });

  it('M26d: a test account may not subscribe for real money; a license-tester subscription is allowed', async () => {
    const saved = process.env.IAP_ALLOW_TEST_PURCHASES;
    delete process.env.IAP_ALLOW_TEST_PURCHASES;
    try {
      const { svc, wallet, repo } = setup({ testAccount: true });
      const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
      await expect(
        verify(svc, 'royal_vault', 'fake.royal_vault.r9aaaa'),
      ).rejects.toMatchObject({
        status: 403,
        response: { code: 'test_account_real_purchase' },
      });
      expect(wallet.grant).not.toHaveBeenCalled();
      expect(repo.rows).toHaveLength(0);

      const log = jest.spyOn(Logger.prototype, 'log').mockImplementation();
      await verify(svc, 'royal_vault', 'fake-test.royal_vault.r9bbbb');
      expect(wallet.grant).toHaveBeenCalledTimes(1);
      // Maulik §88 Q6: stored and logged as a test purchase.
      expect(repo.rows).toEqual([expect.objectContaining({ isTest: true })]);
      expect(log).toHaveBeenCalledWith(
        'IAP_TEST_PURCHASE_ON_TEST_ACCOUNT product=royal_vault',
      );
      log.mockRestore();
      warn.mockRestore();
    } finally {
      if (saved === undefined) delete process.env.IAP_ALLOW_TEST_PURCHASES;
      else process.env.IAP_ALLOW_TEST_PURCHASES = saved;
    }
  });

  it('Maulik §88 Q6: an unflagged account + license-tester subscription + setting off is refused', async () => {
    const saved = process.env.IAP_ALLOW_TEST_PURCHASES;
    delete process.env.IAP_ALLOW_TEST_PURCHASES;
    try {
      const { svc, wallet, repo } = setup({ testAccount: false });
      await expect(
        verify(svc, 'royal_vault', 'fake-test.royal_vault.r9cccc'),
      ).rejects.toMatchObject({ response: { code: 'test_purchase_refused' } });
      expect(wallet.grant).not.toHaveBeenCalled();
      expect(repo.rows).toHaveLength(0);
    } finally {
      if (saved === undefined) delete process.env.IAP_ALLOW_TEST_PURCHASES;
      else process.env.IAP_ALLOW_TEST_PURCHASES = saved;
    }
  });

  it('guests must link first; tokens of other products / unknown products refused', async () => {
    const { svc, linked } = setup();
    linked.v = false;
    await expect(
      verify(svc, 'falcon_vault', 'fake.falcon_vault.g1aaaa'),
    ).rejects.toMatchObject({ response: { code: 'guest_must_link' } });
    linked.v = true;
    await expect(
      verify(svc, 'falcon_vault', 'fake.royal_vault.g2aaaa'),
    ).rejects.toMatchObject({ response: { code: 'purchase_invalid' } });
    await expect(
      verify(svc, 'gold_vault', 'fake.gold_vault.g3aaaa'),
    ).rejects.toMatchObject({ response: { code: 'unknown_product' } });
  });

  it('daily claims: banked days in one lump, idempotent ranges, never above 30 per term', async () => {
    const { svc, now, wallet } = setup();
    await verify(svc, 'royal_vault', 'fake.royal_vault.c1aaaa');
    now.t = day('2026-12-04', 9); // day 4: 4 claims unlocked
    const first = await svc.claim(USER);
    expect(first.data.claimed).toEqual([{ kind: 'royal', claims: 4, rg: 200 }]);
    expect(wallet.grant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: 'sub:claim:google:FAKE.c1aaaa:0-4',
        amount: 200,
      }),
      undefined,
    );
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });
    now.t = day('2027-02-01', 12); // long after the term ended: the other 26 arrive at once
    const rest = await svc.claim(USER);
    expect(rest.data.claimed[0]).toEqual({
      kind: 'royal',
      claims: 26,
      rg: 1300,
    });
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });
    // 750 + 30 × 50 = 2,250 RG for the term
    const total = wallet.grant.mock.calls.reduce(
      (s, c) => s + (c[0] as { amount: number }).amount,
      0,
    );
    expect(total).toBe(2250);
  });

  it('renewal opens a new term (instant RG + NT-005 renewal); grace keeps VIP; expiry lapses with NT-005 lapse once', async () => {
    const { svc, fake, now, inbox, notif, garage, wallet } = setup();
    const token = 'fake.falcon_vault.n1aaaa';
    await verify(svc, 'falcon_vault', token);
    now.t = day('2026-12-08', 11);
    fake.renewSubscription(token);
    await svc.onStoreNotification(token);
    expect(wallet.grant).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 250,
        idempotencyKey: 'sub:instant:google:FAKE.n1aaaa..0',
      }),
    );
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.SUBSCRIPTION_RENEWAL,
        template: 'vault',
      }),
    );
    expect(notif.push).toHaveBeenCalledWith(
      expect.objectContaining({ nt: 'NT-005', variant: 'A' }),
    );

    const vip = 'fake.vip.v1aaaa';
    await verify(svc, 'vip', vip);
    expect(await svc.vipActive(USER)).toBe(true);
    fake.setSubscription(vip, { state: 'grace' });
    await svc.onStoreNotification(vip);
    expect(await svc.vipActive(USER)).toBe(true);
    fake.setSubscription(vip, { state: 'expired', expiresAt: now.t });
    now.t = new Date(now.t.getTime() + 1000);
    await svc.onStoreNotification(vip);
    expect(await svc.vipActive(USER)).toBe(false);
    expect(garage.revertVipLapse).toHaveBeenCalled();
    const lapses = inbox.write.mock.calls.filter(
      (c) =>
        (c[0] as { type: string }).type === InboxMessageType.SUBSCRIPTION_LAPSE,
    );
    expect(lapses).toHaveLength(1);
    expect(lapses[0][0]).toMatchObject({
      vars: {
        sku_name: "Sultan's VIP Circle",
        lapse_effect: 'VIP frame and title are greyed out.',
      },
    });
    await svc.onStoreNotification(vip);
    expect(
      inbox.write.mock.calls.filter(
        (c) =>
          (c[0] as { type: string }).type ===
          InboxMessageType.SUBSCRIPTION_LAPSE,
      ),
    ).toHaveLength(1);
  });

  it('TC-896: the renewal mail carries every row of the board (LOB-08d) and never a per-day price (#12)', async () => {
    const { svc, fake, now, inbox } = setup();
    const renewalVars = (product: string) =>
      (
        inbox.write.mock.calls
          .map((c) => c[0] as { type: string; vars: Record<string, unknown> })
          .filter((w) => w.type === InboxMessageType.SUBSCRIPTION_RENEWAL)
          .find((w) => w.vars.sku_name === product) ?? { vars: {} }
      ).vars;
    await verify(svc, 'falcon_vault', 'fake.falcon_vault.r1aaaa');
    now.t = day('2026-12-08', 11);
    fake.renewSubscription('fake.falcon_vault.r1aaaa');
    await svc.onStoreNotification('fake.falcon_vault.r1aaaa');
    const falcon = renewalVars('Falcon Vault');
    expect(falcon).toMatchObject({
      kind: 'falcon',
      granted_rg: '250',
      daily_claim: '75 a day for 6 days',
      next_renewal: '15 Dec 2026',
    });
    expect(String(falcon.plan)).toMatch(/^Falcon Vault · .+/);
    expect(falcon).not.toHaveProperty('per_day');

    // VIP pays no currency: only the plan and the next renewal
    now.t = day('2026-12-08', 12);
    await verify(svc, 'vip', 'fake.vip.r1aaaa');
    now.t = day('2027-01-08', 13);
    fake.renewSubscription('fake.vip.r1aaaa');
    await svc.onStoreNotification('fake.vip.r1aaaa');
    const vip = renewalVars("Sultan's VIP Circle");
    expect(vip).toMatchObject({ kind: 'vip' });
    expect(String(vip.plan)).toMatch(/^Sultan's VIP Circle · .+/);
    expect(vip.next_renewal).toEqual(expect.stringMatching(/Feb 2027$/));
    expect(vip).not.toHaveProperty('granted_rg');
    expect(vip).not.toHaveProperty('daily_claim');
  });

  it('VIP terms get their member rewards (season month); VIP grants no RG', async () => {
    const { svc, rewards, wallet, repo, now } = setup();
    now.t = day('2027-01-05', 10); // Season 1 month 1 (BF19: S1 = Jan 2027)
    await verify(svc, 'vip', 'fake.vip.m1aaaa');
    expect(wallet.grant).not.toHaveBeenCalled();
    expect(rewards.grantDue).toHaveBeenCalledTimes(1);
    expect(rewards.grantDue).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'vip' }),
      SUBSCRIPTIONS_DEFAULTS,
      expect.any(Date),
      { season: 1, month: 1 },
      SEASON_CALENDAR_DEFAULTS.seasons,
    );
    expect(repo.rows[0].terms[0]).toMatchObject({
      season: 1,
      seasonMonth: 1,
      instantRg: 0,
      claims: 0,
    });
  });

  it('R16: a refunded vault term takes back instant + claimed RG (may go below 0), NT-039 note, perks end', async () => {
    const { svc, fake, now, wallet, inbox } = setup();
    const token = 'fake.royal_vault.f1aaaa';
    await verify(svc, 'royal_vault', token);
    now.t = day('2026-12-03', 9);
    await svc.claim(USER); // 3 claims = 150
    now.t = day('2026-12-03', 10);
    const n = await svc.voidOrders([
      {
        purchaseToken: token,
        orderId: 'FAKE.f1aaaa',
        voidedAt: now.t,
        kind: 'subscription',
      },
    ]);
    expect(n).toBe(1);
    expect(wallet.clawbackRg).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: WalletCurrency.RG,
        amount: 900,
        source: WalletSource.IAP,
        referenceType: 'iap_refund',
        idempotencyKey: 'sub:void:google:FAKE.f1aaaa',
      }),
    );
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.REFUND,
        vars: expect.objectContaining({
          pack_name: 'Royal Vault',
          rg_amount: '900',
        }),
      }),
    );
    const { data } = await svc.view(USER);
    expect(data.holdings.royal).toMatchObject({
      active: false,
      state: SubscriptionState.REVOKED,
    });
    now.t = day('2026-12-20');
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });
    // the same refund again changes nothing; a later store answer does not reopen the term
    expect(
      await svc.voidOrders([
        {
          purchaseToken: token,
          orderId: 'FAKE.f1aaaa',
          voidedAt: now.t,
          kind: 'subscription',
        },
      ]),
    ).toBe(0);
    await svc.onStoreNotification(token);
    expect((await svc.view(USER)).data.holdings.royal?.state).toBe(
      SubscriptionState.REVOKED,
    );
    void fake;
  });

  it('R16: a refunded VIP term revokes its member rewards; VIP ends; NT-039 VIP variant (BF15)', async () => {
    const { svc, rewards, inbox } = setup();
    await verify(svc, 'vip', 'fake.vip.x1aaaa');
    await svc.voidOrders([
      {
        purchaseToken: 'fake.vip.x1aaaa',
        orderId: 'FAKE.x1aaaa',
        voidedAt: new Date(),
        kind: 'subscription',
      },
    ]);
    expect(rewards.revokeTerm).toHaveBeenCalledTimes(1);
    expect(await svc.vipActive(USER)).toBe(false);
    // NT-039 "VIP refund" instead of variant A: perks + member items removed, CTA View VIP
    const refunds = inbox.write.mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .filter((m) => m.type === InboxMessageType.REFUND);
    expect(refunds).toEqual([
      {
        userId: USER,
        type: InboxMessageType.REFUND,
        sourceRef: 'sub:FAKE.x1aaaa',
        template: 'vip',
        vars: { store: 'Google Play', order_id: 'FAKE.x1aaaa' },
        deeplink: 'sultanx://store/vip',
      },
    ]);
  });

  it('a refunded vault term keeps NT-039 variant A (not the VIP variant)', async () => {
    const { svc, inbox } = setup();
    await verify(svc, 'falcon_vault', 'fake.falcon_vault.y1aaaa');
    await svc.voidOrders([
      {
        purchaseToken: 'fake.falcon_vault.y1aaaa',
        orderId: 'FAKE.y1aaaa',
        voidedAt: new Date(),
        kind: 'subscription',
      },
    ]);
    const refund = inbox.write.mock.calls
      .map((c) => c[0] as Record<string, unknown>)
      .find((m) => m.type === InboxMessageType.REFUND);
    expect(refund?.template).toBe('rg_pack');
  });

  it('LOB-06 card after a win alternates; dismiss = 14 days', async () => {
    const { svc, now, users } = setup();
    expect((await svc.offerCard(USER)).data).toMatchObject({
      show: true,
      kind: 'vaults',
    });
    // same lobby again: same card
    expect((await svc.offerCard(USER)).data).toMatchObject({
      show: true,
      kind: 'vaults',
    });
    users.findByIdFullDoc.mockResolvedValue({
      completedMatches: 26,
      lastMatch: { matchId: 'm10', outcome: 'win' },
    });
    expect((await svc.offerCard(USER)).data.show).toBe(false); // < 7 days
    now.t = day('2026-12-09');
    expect((await svc.offerCard(USER)).data).toMatchObject({
      show: true,
      kind: 'vip',
    });
    await svc.dismissCard(USER);
    users.findByIdFullDoc.mockResolvedValue({
      completedMatches: 30,
      lastMatch: { matchId: 'm11', outcome: 'win' },
    });
    now.t = day('2026-12-20');
    expect((await svc.offerCard(USER)).data.show).toBe(false);
    now.t = day('2026-12-24');
    expect((await svc.offerCard(USER)).data.show).toBe(true);
  });
});

describe('BF15 · Subscriptions #18 / #19: grace, account hold, banked RG', () => {
  beforeEach(() => delete process.env.MONGO_TRANSACTIONS);

  const instantKeys = (wallet: ReturnType<typeof setup>['wallet']) =>
    wallet.grant.mock.calls
      .map((c) => (c[0] as { idempotencyKey: string }).idempotencyKey)
      .filter((k) => k.startsWith('sub:instant:'));

  it('grace: the renewal grants nothing (no instant RG, claims bank, no receipt); payment through → 750 once + the banked days in one claim', async () => {
    const { svc, fake, now, wallet, inbox } = setup();
    const token = 'fake.royal_vault.g1aaaa';
    await verify(svc, 'royal_vault', token); // 1 Dec 10:00 → 1 Jan 10:00
    now.t = day('2027-01-01', 11);
    await svc.claim(USER); // term 1: all 30 claims (#18: banked RG after its end)

    // renewal payment fails: grace until 8 Jan; Play shows the declined renewal order
    fake.failRenewal(token, day('2027-01-08', 10));
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toEqual(['sub:instant:google:FAKE.g1aaaa']);
    expect(
      inbox.write.mock.calls.filter(
        (c) =>
          (c[0] as { type: string }).type ===
          InboxMessageType.SUBSCRIPTION_RENEWAL,
      ),
    ).toHaveLength(0);
    now.t = day('2027-01-04', 12);
    let vaults = (await svc.vaults(USER)).data.vaults;
    expect(vaults[0]).toMatchObject({
      kind: 'royal',
      active: true,
      paymentPending: true,
      pendingClaims: 4, // 1–4 Jan banked, not claimable
      pendingRg: 200, // BF15b LOB-05d "Claims saved"
      claimed: 0,
      claims: 30,
      readyClaims: 0,
      nextClaimAt: null,
    });
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });

    // the payment goes through on 4 Jan (billing date kept: 1 Feb)
    fake.setSubscription(token, {
      state: 'active',
      expiresAt: day('2027-02-01', 10),
    });
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toEqual([
      'sub:instant:google:FAKE.g1aaaa',
      'sub:instant:google:FAKE.g1aaaa..0',
    ]);
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.SUBSCRIPTION_RENEWAL,
        sourceRef: 'sub:FAKE.g1aaaa..0',
      }),
    );
    vaults = (await svc.vaults(USER)).data.vaults;
    expect(vaults[0]).toMatchObject({
      paymentPending: false,
      pendingClaims: 0,
      readyClaims: 4,
    });
    const claimed = await svc.claim(USER);
    expect(claimed.data.claimed).toEqual([
      { kind: 'royal', claims: 4, rg: 200 },
    ]);
    expect(wallet.grant).toHaveBeenLastCalledWith(
      expect.objectContaining({
        idempotencyKey: 'sub:claim:google:FAKE.g1aaaa..0:0-4',
      }),
      undefined,
    );
    // the store says "paid" again (RTDN + resync): nothing twice
    await svc.onStoreNotification(token);
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toHaveLength(2);
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });
  });

  it('grace with no new order shown (latest successful order): nothing new until paid; the paid renewal starts where the last term ended, so the grace days bank', async () => {
    const { svc, fake, now, wallet } = setup();
    const token = 'fake.royal_vault.g2aaaa';
    await verify(svc, 'royal_vault', token);
    now.t = day('2027-01-01', 11);
    fake.setSubscription(token, {
      state: 'grace',
      expiresAt: day('2027-01-08', 10),
    });
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toHaveLength(1);
    expect((await svc.vaults(USER)).data.vaults[0]).toMatchObject({
      active: true,
      paymentPending: true,
      pendingClaims: 1, // BF15b: 1 Jan, counted from the last paid term's end
      pendingRg: 50,
    });
    now.t = day('2027-01-04', 12);
    // BF15b · #20: the saved days show while no new order is visible yet
    await svc.claim(USER); // the first term's 30 (ended)
    expect((await svc.vaults(USER)).data.vaults[0]).toMatchObject({
      paymentPending: true,
      pendingClaims: 4,
      pendingRg: 200,
      claimed: 0,
      claims: 30,
      readyClaims: 0,
    });
    fake.renewSubscription(token);
    fake.setSubscription(token, { expiresAt: day('2027-02-01', 10) });
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toHaveLength(2);
    const { data } = await svc.claim(USER);
    // the 4 grace days of the paid renewal (the first term's 30 were claimed above)
    expect(data.claimed).toEqual([{ kind: 'royal', claims: 4, rg: 200 }]);
  });

  it('payment fails: account hold = lapse (NT-005 once, vault closed); the unpaid renewal never pays; banked RG of the paid term stays claimable (#18)', async () => {
    const { svc, fake, now, wallet, inbox } = setup();
    const token = 'fake.falcon_vault.h1aaaa';
    await verify(svc, 'falcon_vault', token); // 1 Dec 10:00 → 8 Dec 10:00
    now.t = day('2026-12-08', 11);
    fake.failRenewal(token, day('2026-12-11', 10)); // Falcon grace 3 days
    await svc.onStoreNotification(token);
    expect(await svc.heldKinds(USER)).toEqual(new Set(['falcon'])); // perks / vault open in grace
    now.t = day('2026-12-11', 11);
    fake.setSubscription(token, { state: 'on_hold' });
    await svc.onStoreNotification(token);
    expect(await svc.heldKinds(USER)).toEqual(new Set());
    const lapses = () =>
      inbox.write.mock.calls.filter(
        (c) =>
          (c[0] as { type: string }).type ===
          InboxMessageType.SUBSCRIPTION_LAPSE,
      );
    expect(lapses()).toHaveLength(1);
    // the paid week's 6 claims arrive in one lump after the lapse (#18); no new daily claims
    const v = (await svc.vaults(USER)).data.vaults[0];
    expect(v).toMatchObject({
      active: false,
      readyClaims: 6,
      pendingClaims: 0,
    });
    expect((await svc.claim(USER)).data.claimed).toEqual([
      { kind: 'falcon', claims: 6, rg: 450 },
    ]);
    now.t = day('2026-12-15', 12);
    await svc.onStoreNotification(token);
    await expect(svc.claim(USER)).rejects.toMatchObject({
      response: { code: 'nothing_to_claim' },
    });
    expect(instantKeys(wallet)).toEqual(['sub:instant:google:FAKE.h1aaaa']);
    expect(lapses()).toHaveLength(1);
  });

  it('account hold recovered: the renewal is paid once and its term restarts at the recovery (hold days never bank)', async () => {
    const { svc, fake, now, wallet, repo } = setup();
    const token = 'fake.falcon_vault.h2aaaa';
    await verify(svc, 'falcon_vault', token);
    now.t = day('2026-12-08', 11);
    fake.failRenewal(token, day('2026-12-11', 10));
    await svc.onStoreNotification(token);
    now.t = day('2026-12-11', 11);
    fake.setSubscription(token, { state: 'on_hold' });
    await svc.onStoreNotification(token);
    await svc.claim(USER); // the paid week

    // recovered on 20 Dec: a new billing period 20 → 27 Dec
    now.t = day('2026-12-20', 12);
    fake.setSubscription(token, {
      state: 'active',
      expiresAt: day('2026-12-27', 12),
    });
    await svc.onStoreNotification(token);
    expect(instantKeys(wallet)).toEqual([
      'sub:instant:google:FAKE.h1aaaa'.replace('h1', 'h2'),
      'sub:instant:google:FAKE.h2aaaa..0',
    ]);
    const term = repo.rows[0].terms[1];
    expect(term).toMatchObject({ awaitingPayment: false });
    expect(new Date(term.startAt).toISOString()).toBe(
      day('2026-12-20', 12).toISOString(),
    );
    expect((await svc.claim(USER)).data.claimed).toEqual([
      { kind: 'falcon', claims: 1, rg: 75 },
    ]);
    expect(await svc.heldKinds(USER)).toEqual(new Set(['falcon']));
  });

  it('VIP perks stay in grace (+10 %, early plate window); lapse only on hold', async () => {
    const { svc, fake, now, garage } = setup();
    const token = 'fake.vip.p1aaaa';
    await verify(svc, 'vip', token); // 1 Dec → 1 Jan
    now.t = day('2027-01-01', 11);
    fake.failRenewal(token, day('2027-01-08', 10));
    await svc.onStoreNotification(token);
    expect(await svc.vipActive(USER)).toBe(true);
    expect(garage.revertVipLapse).not.toHaveBeenCalled();
    now.t = day('2027-01-08', 11);
    fake.setSubscription(token, { state: 'on_hold' });
    await svc.onStoreNotification(token);
    expect(await svc.vipActive(USER)).toBe(false);
    expect(garage.revertVipLapse).toHaveBeenCalled();
  });
});

describe('BF15 · NT-004 / NT-020 audiences', () => {
  beforeEach(() => delete process.env.MONGO_TRANSACTIONS);
  const verifyAs = (
    svc: SubscriptionService,
    user: string,
    productId: string,
    token: string,
  ) => svc.verifyGoogle(user, { productId, purchaseToken: token });

  it('registers itself with the scheduler', () => {
    const { svc, scheduler } = setup();
    svc.onModuleInit();
    expect(scheduler.setSubscriptionAudience).toHaveBeenCalledWith(svc);
  });

  it('NT-004: due when a paid, auto-renewing vault has a claim today not yet taken; skips claimed today, cancelled-pending, grace and lapsed vaults', async () => {
    const { svc, fake, now } = setup();
    const u = Array.from({ length: 6 }, () =>
      new Types.ObjectId().toHexString(),
    );
    await verifyAs(svc, u[0], 'royal_vault', 'fake.royal_vault.a0aaaa');
    await verifyAs(svc, u[1], 'falcon_vault', 'fake.falcon_vault.a1aaaa');
    await verifyAs(svc, u[1], 'royal_vault', 'fake.royal_vault.a1aaaa');
    await svc.claim(u[1], 'falcon'); // Falcon claimed today: only Royal is due
    await verifyAs(svc, u[2], 'royal_vault', 'fake.royal_vault.a2aaaa');
    await svc.claim(u[2]); // claimed today
    await verifyAs(svc, u[3], 'falcon_vault', 'fake.falcon_vault.a3aaaa');
    fake.setSubscription('fake.falcon_vault.a3aaaa', {
      state: 'canceled',
      autoRenewing: false,
    });
    await svc.onStoreNotification('fake.falcon_vault.a3aaaa');
    await verifyAs(svc, u[4], 'royal_vault', 'fake.royal_vault.a4aaaa');
    fake.setSubscription('fake.royal_vault.a4aaaa', { state: 'grace' });
    await svc.onStoreNotification('fake.royal_vault.a4aaaa');
    await verifyAs(svc, u[5], 'falcon_vault', 'fake.falcon_vault.a5aaaa');
    await verifyAs(svc, u[5], 'royal_vault', 'fake.royal_vault.a5aaaa');

    now.t = day('2026-12-01', 19);
    expect(await svc.vaultReminders(u, now.t)).toEqual([
      { userId: u[0], rgDaily: 50, skuName: 'Royal Vault', bankDays: null },
      { userId: u[1], rgDaily: 50, skuName: 'Royal Vault', bankDays: null },
      {
        userId: u[5],
        rgDaily: 125,
        skuName: 'Falcon Vault and Royal Vault',
        bankDays: null,
      },
    ]);
    // next day the claimed Captain is due again (a new claim unlocked); nothing earlier banked: copy A
    now.t = day('2026-12-02', 19);
    expect(await svc.vaultReminders([u[2]], now.t)).toEqual([
      { userId: u[2], rgDaily: 50, skuName: 'Royal Vault', bankDays: null },
    ]);
    // a lapsed vault (banked RG only) is not a subscriber any more
    now.t = day('2027-01-05', 19);
    expect(await svc.vaultReminders([u[0]], now.t)).toEqual([]);
  });

  it('BF15b NT-004 copy B: 1+ earlier days banked in the current term → bank_days = days left in the term (state rule)', async () => {
    const { svc, now } = setup();
    const royal = new Types.ObjectId().toHexString();
    const falcon = new Types.ObjectId().toHexString();
    const both = new Types.ObjectId().toHexString();
    await verifyAs(svc, royal, 'royal_vault', 'fake.royal_vault.b1aaaa'); // 1 Dec 10:00 → 1 Jan 10:00
    await verifyAs(svc, falcon, 'falcon_vault', 'fake.falcon_vault.b2aaaa'); // 1 Dec 10:00 → 8 Dec 10:00
    await verifyAs(svc, both, 'falcon_vault', 'fake.falcon_vault.b3aaaa');
    await verifyAs(svc, both, 'royal_vault', 'fake.royal_vault.b3aaaa');
    // 3 Dec 19:00: days 1–3 unclaimed → 2 earlier days banked
    now.t = day('2026-12-03', 19);
    const due = await svc.vaultReminders([royal, falcon, both], now.t);
    expect(due).toEqual([
      // Royal ends 1 Jan 10:00: 28.6 days → 29
      { userId: royal, rgDaily: 50, skuName: 'Royal Vault', bankDays: 29 },
      // Falcon ends 8 Dec 10:00: 4.6 days → 5
      { userId: falcon, rgDaily: 75, skuName: 'Falcon Vault', bankDays: 5 },
      // both banked: the nearest term end
      {
        userId: both,
        rgDaily: 125,
        skuName: 'Falcon Vault and Royal Vault',
        bankDays: 5,
      },
    ]);
    // claimed yesterday, today's claim only → copy A
    now.t = day('2026-12-04', 9);
    await svc.claim(royal);
    now.t = day('2026-12-05', 19);
    expect((await svc.vaultReminders([royal], now.t))[0].bankDays).toBe(null);
  });

  it('NT-004 / NT-020 pages: vault holders = active only; VIP members = active, cancelled-pending and grace', async () => {
    const { svc, repo } = setup();
    await svc.vaultHolders(null, 500);
    expect(repo.userPage).toHaveBeenLastCalledWith(
      ['falcon', 'royal'],
      [SubscriptionState.ACTIVE],
      expect.any(Date),
      null,
      500,
    );
    await svc.vipMembers('abc', 500);
    expect(repo.userPage).toHaveBeenLastCalledWith(
      ['vip'],
      [
        SubscriptionState.ACTIVE,
        SubscriptionState.CANCELED,
        SubscriptionState.GRACE,
      ],
      expect.any(Date),
      'abc',
      500,
    );
  });
});

describe('BF16 · EX-013 Falcon Vault price (second Play product)', () => {
  const ALT = 'falcon_vault_399';
  const SUBS = subscriptionsSchema.parse({
    ...SUBSCRIPTIONS_DEFAULTS,
    alt_products: [
      { kind: 'falcon', product_id: ALT, usd: 3.99, enabled: true },
    ],
  });

  function withHooks(arm: { variant: string; value: string } | null) {
    const t = setup();
    const base = t.config.get.getMockImplementation()!;
    t.config.get.mockImplementation((k: string) =>
      k === 'subscriptions' ? Promise.resolve(SUBS) : base(k),
    );
    const hooks = {
      falconProduct: jest.fn(async () => arm),
      exposeFalconPrice: jest.fn(async () => true),
      noteFalconPurchase: jest.fn(async () => undefined),
    };
    Object.assign(t.svc, { abHooks: hooks });
    return { ...t, hooks };
  }

  it('B: the Vaults page offers the Falcon Vault as the second product, same RG; the page exposes, the verify reply does not', async () => {
    const { svc, hooks } = withHooks({ variant: 'B', value: ALT });
    const { data } = await svc.view(USER, { country: 'EG', expose: true });
    const falcon = data.products.find((p) => p.kind === 'falcon')!;
    const main = SUBS.products.find((p) => p.kind === 'falcon')!;
    expect(falcon.productId).toBe(ALT);
    expect(falcon.totalRg).toBe(main.instant_rg + main.daily_rg * main.claims);
    expect(data.products.map((p) => p.productId)).toEqual(
      expect.arrayContaining(['royal_vault', 'vip']),
    );
    expect(hooks.falconProduct).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({ country: 'EG', falconEver: false }),
    );
    expect(hooks.exposeFalconPrice).toHaveBeenCalledWith(USER, 'B');
    // The verify reply re-reads the page without logging an exposure.
    hooks.exposeFalconPrice.mockClear();
    await svc.view(USER);
    expect(hooks.exposeFalconPrice).not.toHaveBeenCalled();
  });

  it('the second product records as the Falcon Vault (kind, 30 claims, RG only)', async () => {
    const { svc, repo, wallet } = withHooks(null);
    const { data } = await verify(svc, ALT, `fake.${ALT}.b1aaaa`);
    expect(repo.rows[0]).toMatchObject({ kind: 'falcon', productId: ALT });
    expect(data.holdings.falcon).toMatchObject({ active: true });
    for (const c of wallet.grant.mock.calls)
      expect(c[0].asset).toBe(LedgerAsset.RG);
  });

  it('without alt_products the second product is unknown', async () => {
    const { svc } = setup();
    await expect(verify(svc, ALT, `fake.${ALT}.c1aaaa`)).rejects.toThrow();
  });

  it('control / outside the test: the live Falcon product, no exposure', async () => {
    const t = withHooks(null);
    expect(
      (
        await t.svc.view(USER, { country: 'EG', expose: true })
      ).data.products.find((p) => p.kind === 'falcon')!.productId,
    ).toBe('falcon_vault');
    expect(t.hooks.exposeFalconPrice).not.toHaveBeenCalled();
    await t.svc.offerCard(USER, { country: 'MA' });
    expect(t.hooks.exposeFalconPrice).not.toHaveBeenCalled();
  });

  it('LOB-06a card: offers the arm product and exposes (first Falcon price render on any surface)', async () => {
    const t = withHooks({ variant: 'B', value: ALT });
    const card = (await t.svc.offerCard(USER, { country: 'MA' })).data;
    expect(card).toMatchObject({ show: true, kind: 'vaults' });
    expect(card.products.find((p) => p.kind === 'falcon')!.productId).toBe(ALT);
    expect(t.hooks.falconProduct).toHaveBeenCalledWith(
      USER,
      expect.objectContaining({ country: 'MA', falconEver: false }),
    );
    expect(t.hooks.exposeFalconPrice).toHaveBeenCalledWith(USER, 'B');
  });

  it('LOB-06a card without a Falcon price (Falcon off) does not expose', async () => {
    const t = withHooks({ variant: 'B', value: ALT });
    const off = subscriptionsSchema.parse({
      ...SUBS,
      products: SUBS.products.map((p) =>
        p.kind === 'falcon' ? { ...p, enabled: false } : p,
      ),
    });
    t.config.get.mockImplementation((k: string) =>
      Promise.resolve(
        (
          {
            subscriptions: off,
            iap: IAP_DEFAULTS,
            plates: PLATES_DEFAULTS,
            season_calendar: SEASON_CALENDAR_DEFAULTS,
          } as Record<string, unknown>
        )[k],
      ),
    );
    const card = (await t.svc.offerCard(USER, { country: 'MA' })).data;
    expect(card.products.some((p) => p.kind === 'falcon')).toBe(false);
    expect(t.hooks.exposeFalconPrice).not.toHaveBeenCalled();
  });

  it('excludes only current or past Falcon Vault holders; VIP and Royal Vault holders stay in', async () => {
    const t = withHooks(null);
    await verify(t.svc, 'royal_vault', 'fake.royal_vault.x1aaaa');
    await verify(t.svc, 'vip', 'fake.vip.x2aaaa');
    await t.svc.view(USER, { country: 'EG' });
    expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
      USER,
      expect.objectContaining({ falconEver: false }),
    );
    // A Falcon Vault that has since lapsed still excludes.
    await verify(t.svc, 'falcon_vault', 'fake.falcon_vault.x3aaaa');
    t.now.t = day('2027-03-01', 10);
    expect(t.repo.rows.find((r) => r.kind === 'falcon')).toBeDefined();
    await t.svc.view(USER, { country: 'EG' });
    expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
      USER,
      expect.objectContaining({ falconEver: true }),
    );
  });

  describe('store country (Maulik §83 #1)', () => {
    it('the client country is saved on the Captain and used; without one the saved country is used', async () => {
      const t = withHooks(null);
      await t.svc.view(USER, { country: 'eg' });
      expect(t.users.setStoreCountry).toHaveBeenCalledWith(USER, 'EG');
      expect(t.store.country).toBe('EG');
      await t.svc.view(USER);
      expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
        USER,
        expect.objectContaining({ country: 'EG' }),
      );
      // LOB-06a reads the saved country from the user doc it already loads.
      t.users.findLeanById.mockClear();
      await t.svc.offerCard(USER);
      expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
        USER,
        expect.objectContaining({ country: 'EG' }),
      );
      expect(t.users.findLeanById).not.toHaveBeenCalled();
    });

    it('an unchanged or invalid country writes nothing', async () => {
      const t = withHooks(null);
      t.store.country = 'MA';
      await t.svc.offerCard(USER, { country: 'MA' });
      await t.svc.view(USER, { country: 'Egypt' });
      expect(t.users.setStoreCountry).not.toHaveBeenCalled();
      expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
        USER,
        expect.objectContaining({ country: 'MA' }),
      );
    });

    it('a read failure falls back to the sent country (none = control)', async () => {
      const t = withHooks(null);
      t.users.findLeanById.mockRejectedValueOnce(new Error('down'));
      await t.svc.view(USER);
      expect(t.hooks.falconProduct).toHaveBeenLastCalledWith(
        USER,
        expect.objectContaining({ country: null }),
      );
    });

    it('purchase: Play regionCode is stored on the row and becomes the store country', async () => {
      const t = withHooks(null);
      t.fake.regionCode = 'EG';
      await verify(t.svc, ALT, `fake.${ALT}.r1aaaa`);
      expect(t.repo.rows[0]).toMatchObject({
        productId: ALT,
        regionCode: 'EG',
      });
      expect(t.store.country).toBe('EG');
    });

    it('purchase: a mismatch (saved MA, Play SA; B product outside EG / MA) is logged, the purchase is kept', async () => {
      const t = withHooks(null);
      const warn = jest
        .spyOn((t.svc as unknown as { logger: Logger }).logger, 'warn')
        .mockImplementation(() => undefined);
      t.store.country = 'MA';
      t.fake.regionCode = 'SA';
      const { data } = await verify(t.svc, ALT, `fake.${ALT}.r2aaaa`);
      expect(data.holdings.falcon).toMatchObject({ active: true });
      const lines = warn.mock.calls.map((c) => String(c[0]));
      expect(lines.some((l) => l.includes('outside EG/MA'))).toBe(true);
      expect(
        lines.some((l) => l.includes('saved MA') && l.includes('Play SA')),
      ).toBe(true);
      expect(t.store.country).toBe('SA');
    });

    it('§84 mismatch: purchase kept, arm kept, exposure flagged, store country = Play', async () => {
      const t = withHooks({ variant: 'B', value: ALT });
      jest
        .spyOn((t.svc as unknown as { logger: Logger }).logger, 'warn')
        .mockImplementation(() => undefined);
      t.store.country = 'EG';
      t.fake.regionCode = 'MA';
      const { data } = await verify(t.svc, ALT, `fake.${ALT}.r4aaaa`);
      expect(data.holdings.falcon).toMatchObject({ active: true });
      expect(t.hooks.noteFalconPurchase).toHaveBeenCalledWith(USER, {
        countryMismatch: true,
      });
      expect(t.store.country).toBe('MA');
      // The arm is not re-read for the purchase, and still offered after.
      const view = await t.svc.view(USER);
      expect(
        view.data.products.find((p) => p.kind === 'falcon')!.productId,
      ).toBe(ALT);
      // A restore (same token again) is not a new purchase.
      t.hooks.noteFalconPurchase.mockClear();
      await verify(t.svc, ALT, `fake.${ALT}.r4aaaa`);
      expect(t.hooks.noteFalconPurchase).not.toHaveBeenCalled();
    });

    it('§84 no mismatch: buyer noted without a flag; logs carry no user id', async () => {
      const t = withHooks(null);
      const warn = jest
        .spyOn((t.svc as unknown as { logger: Logger }).logger, 'warn')
        .mockImplementation(() => undefined);
      t.store.country = 'EG';
      t.fake.regionCode = 'EG';
      await verify(t.svc, 'falcon_vault', 'fake.falcon_vault.r5aaaa');
      expect(t.hooks.noteFalconPurchase).toHaveBeenCalledWith(USER, {
        countryMismatch: false,
      });
      t.store.country = 'SA';
      await verify(t.svc, ALT, `fake.${ALT}.r6aaaa`);
      for (const c of warn.mock.calls) expect(String(c[0])).not.toContain(USER);
    });

    it('purchase without a Play regionCode leaves the store country alone', async () => {
      const t = withHooks(null);
      t.store.country = 'EG';
      await verify(t.svc, 'falcon_vault', 'fake.falcon_vault.r3aaaa');
      expect(t.users.setStoreCountry).not.toHaveBeenCalled();
      expect(t.repo.rows[0].regionCode).toBeUndefined();
    });
  });
});

describe("BF53 · TC-378 / 379 / 380: the Captain's own reads re-check the store (no RTDN push)", () => {
  beforeEach(() => delete process.env.MONGO_TRANSACTIONS);

  const instantKeys = (wallet: ReturnType<typeof setup>['wallet']) =>
    wallet.grant.mock.calls
      .map((c) => (c[0] as { idempotencyKey: string }).idempotencyKey)
      .filter((k) => k.startsWith('sub:instant:'));

  it('TC-378: a renewal the store took shows on the next Vaults read: new term, +250 RG once, NT-005 receipt, Renews date', async () => {
    const { svc, fake, now, wallet, inbox } = setup();
    const token = 'fake.falcon_vault.b1aaaa';
    await verify(svc, 'falcon_vault', token); // 1 Dec 10:00 → 8 Dec 10:00
    now.t = day('2026-12-08', 11);
    fake.renewSubscription(token); // Play renewed; no push reached the server
    const vaults = (await svc.vaults(USER)).data.vaults;
    expect(instantKeys(wallet)).toEqual([
      'sub:instant:google:FAKE.b1aaaa',
      'sub:instant:google:FAKE.b1aaaa..0',
    ]);
    expect(vaults[0]).toMatchObject({
      kind: 'falcon',
      active: true,
      paymentPending: false,
      renewsAt: day('2026-12-15', 11).toISOString(), // the fake store renews from the renewal time
    });
    expect(inbox.write).toHaveBeenCalledWith(
      expect.objectContaining({
        type: InboxMessageType.SUBSCRIPTION_RENEWAL,
        sourceRef: 'sub:FAKE.b1aaaa..0',
      }),
    );
    // the Store page reads it the same way: nothing twice
    const view = (await svc.view(USER)).data;
    expect(view.holdings.falcon).toMatchObject({ active: true });
    expect(instantKeys(wallet)).toHaveLength(2);
  });

  it('TC-379: a grace period shows as Fix payment (paymentPending), not Ended + Claim', async () => {
    const { svc, fake, now } = setup();
    const token = 'fake.falcon_vault.b2aaaa';
    await verify(svc, 'falcon_vault', token);
    now.t = day('2026-12-08', 11);
    fake.failRenewal(token, day('2026-12-11', 10)); // Falcon grace 3 days
    const v = (await svc.vaults(USER)).data.vaults[0];
    expect(v).toMatchObject({ active: true, paymentPending: true });
    expect((await svc.view(USER)).data.holdings.falcon).toMatchObject({
      state: SubscriptionState.GRACE,
      active: true,
    });
  });

  it('TC-380: the payment fixed in grace pays the renewal on the next read (+250 once, the grace days bank)', async () => {
    const { svc, fake, now, wallet } = setup();
    const token = 'fake.falcon_vault.b3aaaa';
    await verify(svc, 'falcon_vault', token);
    now.t = day('2026-12-08', 11);
    fake.failRenewal(token, day('2026-12-11', 10));
    await svc.vaults(USER); // the grace is seen
    expect(instantKeys(wallet)).toHaveLength(1);
    now.t = day('2026-12-09', 12);
    fake.setSubscription(token, {
      state: 'active',
      expiresAt: day('2026-12-15', 10),
    });
    const { data } = await svc.view(USER);
    expect(data.holdings.falcon).toMatchObject({
      active: true,
      state: SubscriptionState.ACTIVE,
      renewsAt: day('2026-12-15', 10).toISOString(),
    });
    expect(instantKeys(wallet)).toEqual([
      'sub:instant:google:FAKE.b3aaaa',
      'sub:instant:google:FAKE.b3aaaa..0',
    ]);
    const v = (await svc.vaults(USER)).data.vaults[0];
    expect(v).toMatchObject({ paymentPending: false, readyClaims: 8 }); // 6 (term 1) + 8–9 Dec banked in grace
  });

  it('re-reads a row at most once a minute, and only when it is due (past expiry, grace / hold)', async () => {
    const { svc, fake, now } = setup();
    const token = 'fake.falcon_vault.b4aaaa';
    await verify(svc, 'falcon_vault', token);
    const reads = jest.spyOn(fake, 'validateSubscription');
    now.t = day('2026-12-05', 10); // paid and not expired: nothing to re-read
    await svc.vaults(USER);
    expect(reads).not.toHaveBeenCalled();
    now.t = day('2026-12-08', 11);
    await svc.vaults(USER);
    await svc.view(USER);
    expect(reads).toHaveBeenCalledTimes(1); // synced a moment ago
    now.t = new Date(now.t.getTime() + 61_000);
    await svc.view(USER);
    expect(reads).toHaveBeenCalledTimes(2);
  });

  it("the Lobby's two reads at once share one re-read; a row another request holds is skipped; a store error never fails the read", async () => {
    const { svc, fake, now } = setup();
    const token = 'fake.falcon_vault.b5aaaa';
    await verify(svc, 'falcon_vault', token);
    now.t = day('2026-12-08', 11);
    fake.renewSubscription(token);
    const reads = jest.spyOn(fake, 'validateSubscription');
    await Promise.all([svc.view(USER), svc.vaults(USER)]);
    expect(reads).toHaveBeenCalledTimes(1);

    now.t = day('2026-12-15', 11);
    const redis = (svc as unknown as { redis: { tryLock: jest.Mock } }).redis;
    redis.tryLock.mockResolvedValueOnce(false);
    await expect(svc.vaults(USER)).resolves.toBeDefined();
    expect(reads).toHaveBeenCalledTimes(1);

    now.t = day('2026-12-15', 12);
    reads.mockRejectedValueOnce(new Error('store down'));
    const warn = jest
      .spyOn((svc as unknown as { logger: Logger }).logger, 'warn')
      .mockImplementation(() => undefined);
    await expect(svc.view(USER)).resolves.toBeDefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe('BF53 · TC-896: the lapse notice carries the LOB-08e detail', () => {
  beforeEach(() => delete process.env.MONGO_TRANSACTIONS);

  const lapses = (inbox: ReturnType<typeof setup>['inbox']) =>
    inbox.write.mock.calls
      .map((c) => c[0] as { type: string; vars: Record<string, unknown> })
      .filter((w) => w.type === InboxMessageType.SUBSCRIPTION_LAPSE);

  it('VIP: a player date, the Plan row, Kept forever / Greyed out / Stopped (board text), kind for the CTA', async () => {
    const { svc, fake, now, inbox, notif } = setup();
    const vip = 'fake.vip.l1aaaa';
    await verify(svc, 'vip', vip); // 1 Dec 10:00 → 1 Jan 10:00
    now.t = day('2027-01-01', 11);
    fake.setSubscription(vip, { state: 'expired', autoRenewing: false });
    await svc.view(USER); // the re-read sees the lapse
    const [l] = lapses(inbox);
    expect(l.vars).toMatchObject({
      sku_name: "Sultan's VIP Circle",
      end_date: '1 Jan 2027',
      kind: 'vip',
      kept: 'Member cars and monthly accessories you already received.',
      greyed:
        'VIP Name Frame and VIP Title stay in your collection, but you cannot equip them. The slot returns to your previous item.',
      stopped:
        'Profile insights, the +10% pack bonus, early plate bidding and priority support.',
    });
    expect(String(l.vars.plan)).toMatch(/^Sultan's VIP Circle · .+ per month$/);
    expect(notif.push).toHaveBeenCalledWith(
      expect.objectContaining({
        nt: 'NT-005',
        variant: 'B',
        vars: expect.objectContaining({ end_date: '1 Jan 2027' }),
      }),
    );
  });

  it('BF70: a VIP renewal / end push opens Store › VIP; a vault keeps the NT-005 link', async () => {
    const { svc, fake, now, notif } = setup();
    const links = () =>
      (
        notif.push.mock.calls as [
          { nt: string; variant?: string; deeplink?: string },
        ][]
      )
        .map(([p]) => p)
        .filter((p) => p.nt === 'NT-005')
        .map((p) => [p.variant, p.deeplink]);
    await verify(svc, 'vip', 'fake.vip.k1aaaa');
    now.t = day('2027-01-01', 11);
    fake.renewSubscription('fake.vip.k1aaaa');
    await svc.onStoreNotification('fake.vip.k1aaaa');
    expect(links()).toEqual([['A', 'sultanx://store/vip']]);
    fake.setSubscription('fake.vip.k1aaaa', {
      state: 'expired',
      expiresAt: now.t,
    });
    now.t = new Date(now.t.getTime() + 1000);
    await svc.onStoreNotification('fake.vip.k1aaaa');
    expect(links()[1]).toEqual(['B', 'sultanx://store/vip']);
    notif.push.mockClear();
    const falcon = 'fake.falcon_vault.k2aaaa';
    await verify(svc, 'falcon_vault', falcon);
    now.t = new Date(now.t.getTime() + 8 * 24 * 60 * 60 * 1000);
    fake.renewSubscription(falcon);
    await svc.onStoreNotification(falcon);
    expect(links()).toEqual([['A', undefined]]);
  });

  it('Vault: no Greyed out box; Stopped = vault claims; kind falcon', async () => {
    const { svc, fake, now, inbox } = setup();
    const token = 'fake.falcon_vault.l2aaaa';
    await verify(svc, 'falcon_vault', token); // → 8 Dec 10:00
    now.t = day('2026-12-08', 11);
    fake.setSubscription(token, { state: 'expired', autoRenewing: false });
    await svc.vaults(USER);
    const [l] = lapses(inbox);
    expect(l.vars).toMatchObject({
      sku_name: 'Falcon Vault',
      end_date: '8 Dec 2026',
      kind: 'falcon',
      greyed: null,
      stopped: 'Vault claims. No new daily claims start.',
    });
    expect(String(l.vars.plan)).toMatch(/^Falcon Vault · .+ per week$/);
  });
});

describe('BF70 · TC-110: renewals the server missed', () => {
  const token = 'fake.falcon_vault.m1aaaa';
  const order = (n: number) => FakeReceiptValidator.orderId('m1aaaa', n);
  /** Subscribed on 1 Dec; the store then renews on time while the server hears nothing. */
  const missRenewals = async (s: ReturnType<typeof setup>, days: string[]) => {
    await verify(s.svc, 'falcon_vault', token);
    for (const d of days) {
      s.now.t = day(d, 10);
      s.fake.renewSubscription(token);
    }
  };
  const instants = (s: ReturnType<typeof setup>) =>
    [...s.keys.keys()].filter((k) => k.startsWith('sub:instant:'));
  const row = async (s: ReturnType<typeof setup>) =>
    (await s.repo.findByToken('google', token))!;

  it('two missed weeks: +250 each once, all their claims, a receipt and a push each, terms in order', async () => {
    const s = setup();
    await missRenewals(s, ['2026-12-08', '2026-12-15', '2026-12-22']);
    s.now.t = day('2026-12-22', 12);
    s.inbox.write.mockClear();
    await s.svc.onStoreNotification(token);

    expect(instants(s)).toEqual(
      [0, 1, 2, 3].map((n) => `sub:instant:google:${order(n)}`),
    );
    expect(s.rg()).toBe(1000);
    const r = await row(s);
    expect(r.terms.map((t) => t.orderId)).toEqual([0, 1, 2, 3].map(order));
    expect(r.terms.map((t) => !!t.lateAt)).toEqual([false, true, true, false]);
    expect(r.terms[3].startAt).toEqual(r.terms[2].endAt);
    expect(s.inbox.write).toHaveBeenCalledTimes(3);
    expect(s.notif.push).toHaveBeenCalledTimes(3);
    // 3 ended weeks × 6 claims + today's
    const { data } = await s.svc.claim(USER);
    expect(data.totalRg).toBe(19 * 75);

    // again: nothing is asked or paid twice
    const ask = jest.spyOn(s.fake, 'subscriptionOrder');
    await s.svc.onStoreNotification(token);
    await s.svc.settleUncheckedOrders();
    expect(ask).not.toHaveBeenCalled();
    expect(s.rg()).toBe(1000 + 19 * 75);
  });

  it('the plan ended with its last renewal missed: paid, then the lapse notice; the new week does not stay open', async () => {
    const s = setup();
    await missRenewals(s, ['2026-12-08']);
    s.now.t = day('2026-12-16', 12);
    s.fake.setSubscription(token, { state: 'expired', autoRenewing: false });
    await s.svc.onStoreNotification(token);
    expect(s.rg()).toBe(500);
    const types = (
      s.inbox.write.mock.calls as unknown as [{ type: string }][]
    ).map(([m]) => m.type);
    expect(types.slice(-2)).toEqual([
      InboxMessageType.SUBSCRIPTION_RENEWAL,
      InboxMessageType.SUBSCRIPTION_LAPSE,
    ]);
    const { data } = await s.svc.claim(USER);
    expect(data.totalRg).toBe(12 * 75);
    expect((await s.svc.view(USER)).data.holdings.falcon?.active).toBe(false);
  });

  it('an order never paid, refunded or unknown gives nothing and is not asked for again; the next week starts at its own period', async () => {
    for (const patch of [
      { state: 'unpaid' as const },
      { state: 'refunded' as const },
      null,
    ]) {
      const s = setup();
      await missRenewals(s, ['2026-12-08', '2026-12-15']);
      s.fake.setOrder(order(1), patch);
      await s.svc.onStoreNotification(token);
      expect(instants(s)).toEqual([
        `sub:instant:google:${order(0)}`,
        `sub:instant:google:${order(2)}`,
      ]);
      const r = await row(s);
      expect(r.closedOrders).toEqual([order(1)]);
      expect(r.ordersCheckedAt).toBeDefined();
      expect(r.terms[1].startAt).toEqual(day('2026-12-15', 10));
      const ask = jest.spyOn(s.fake, 'subscriptionOrder');
      await s.svc.onStoreNotification(token);
      expect(ask).not.toHaveBeenCalled();
    }
  });

  it('the store cannot answer yet: the new week still opens, the hourly job asks again and pays once', async () => {
    const s = setup();
    await missRenewals(s, ['2026-12-08', '2026-12-15']);
    const ask = jest
      .spyOn(s.fake, 'subscriptionOrder')
      .mockRejectedValueOnce(new Error('503'));
    await s.svc.onStoreNotification(token);
    expect(s.rg()).toBe(500);
    expect((await row(s)).ordersCheckedAt).toBeUndefined();

    s.fake.setOrder(order(1), { state: 'pending' });
    expect(await s.svc.settleUncheckedOrders()).toBe(1);
    expect(s.rg()).toBe(500);
    s.fake.setOrder(order(1), { state: 'paid' });
    expect(await s.svc.settleUncheckedOrders()).toBe(1);
    expect(s.rg()).toBe(750);
    expect((await row(s)).terms.map((t) => t.orderId)).toEqual(
      [0, 1, 2].map(order),
    );
    expect(await s.svc.settleUncheckedOrders()).toBe(0);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it('pay-back: a plan from before BF70 that ended within 60 days is paid; an older one is left', async () => {
    for (const [at, paid] of [
      ['2027-02-10', 500],
      ['2027-02-20', 250],
    ] as const) {
      const s = setup();
      await missRenewals(s, ['2026-12-08']);
      s.fake.setSubscription(token, { state: 'expired', autoRenewing: false });
      // the row as the old server left it: ended, last renewal never seen
      const r = await row(s);
      await s.repo.update(String(r._id), {
        state: SubscriptionState.EXPIRED,
        expiresAt: day('2026-12-15', 10),
      });
      await s.repo.unset(String(r._id), ['ordersCheckedAt']);
      s.now.t = day(at, 12);
      await s.svc.settleUncheckedOrders();
      expect(s.rg()).toBe(paid);
    }
  });

  it('an order opened unpaid in grace and paid before the next renewal is paid too', async () => {
    const s = setup();
    await verify(s.svc, 'falcon_vault', token);
    s.now.t = day('2026-12-08', 10);
    s.fake.failRenewal(token, day('2026-12-11', 10));
    await s.svc.onStoreNotification(token);
    expect(s.rg()).toBe(250);
    s.fake.setSubscription(token, {
      state: 'active',
      expiresAt: day('2026-12-15', 10),
    });
    s.now.t = day('2026-12-15', 10);
    s.fake.renewSubscription(token);
    await s.svc.onStoreNotification(token);
    expect(s.rg()).toBe(750);
    const r = await row(s);
    expect(r.terms[1]).toMatchObject({
      awaitingPayment: false,
      startAt: day('2026-12-08', 10),
      endAt: day('2026-12-15', 10),
    });
  });

  it('a refund of an order that has no term takes back nothing', async () => {
    const s = setup();
    await missRenewals(s, ['2026-12-08']);
    s.fake.voidSubscriptionOrder(token, order(1), s.now.t);
    expect(await s.svc.voidOrders(await s.fake.listVoided(new Date(0)))).toBe(
      0,
    );
    expect(s.wallet.clawbackRg).not.toHaveBeenCalled();
    expect((await row(s)).terms[0].revokedAt).toBeUndefined();
  });

  it('a missed VIP month asks for its rewards with the season calendar, also after the end', async () => {
    const s = setup();
    const vip = 'fake.vip.v9aaaa';
    await verify(s.svc, 'vip', vip);
    s.now.t = day('2027-01-01', 10);
    s.fake.renewSubscription(vip);
    s.now.t = day('2027-02-03', 10);
    s.fake.setSubscription(vip, { state: 'expired', autoRenewing: false });
    s.rewards.grantDue.mockClear();
    await s.svc.onStoreNotification(vip);
    expect(s.rewards.grantDue).toHaveBeenCalledWith(
      expect.objectContaining({
        terms: [
          expect.anything(),
          expect.objectContaining({ lateAt: s.now.t }),
        ],
      }),
      expect.anything(),
      s.now.t,
      expect.anything(),
      SEASON_CALENDAR_DEFAULTS.seasons,
    );
  });
});
