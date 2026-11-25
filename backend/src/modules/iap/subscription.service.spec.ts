import { Types } from 'mongoose';
import { IAP_DEFAULTS } from '../config/keys/iap.schema';
import { PLATES_DEFAULTS } from '../config/keys/plates.schema';
import { SEASON_CALENDAR_DEFAULTS } from '../config/keys/season-calendar.schema';
import { SUBSCRIPTIONS_DEFAULTS } from '../config/keys/subscriptions.schema';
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
    addTerm: jest.fn((id: string, t: SubscriptionTerm) => {
      const r = byId(id)!;
      if (r.terms.some((x) => x.orderId === t.orderId))
        return Promise.resolve(null);
      r.terms.push(copy(t));
      return Promise.resolve(copy(r));
    }),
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
  };
}

function setup() {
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
  const users = {
    getPlayerIdByUserId: jest.fn(() => Promise.resolve('1234567890')),
    findByIdFullDoc: jest.fn(() =>
      Promise.resolve({
        completedMatches: 25,
        lastMatch: { matchId: 'm9', outcome: 'win' },
      }),
    ),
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
    grantForTerm: jest.fn(() => Promise.resolve(true)),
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
  );
  return {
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
        idempotencyKey: 'sub:instant:google:FAKE.n1aaaa..1',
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

  it('VIP terms get their member rewards (season month); VIP grants no RG', async () => {
    const { svc, rewards, wallet, repo } = setup();
    await verify(svc, 'vip', 'fake.vip.m1aaaa');
    expect(wallet.grant).not.toHaveBeenCalled();
    expect(rewards.grantForTerm).toHaveBeenCalledTimes(1);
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

  it('R16: a refunded VIP term revokes its member rewards; VIP ends', async () => {
    const { svc, rewards } = setup();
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
