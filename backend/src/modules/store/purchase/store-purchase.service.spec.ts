import { Types } from 'mongoose';
import {
  StorePurchaseService,
  type SpendDraft,
} from './store-purchase.service';
import { M17BattlePassPurchase } from './battle-pass-purchase.adapter';
import { StoreOrderStatus } from '../schemas/store-front.schema';

jest.mock('@/common/mongo/transaction.util', () => ({
  isMongoTransactionsEnabled: jest.fn(() => true),
  runInMongoTransaction: jest.fn((_c: unknown, fn: (s: unknown) => unknown) =>
    fn({ id: 'session' }),
  ),
}));
import * as tx from '@/common/mongo/transaction.util';

const USER = new Types.ObjectId().toHexString();

function setup(opts: { bundles?: boolean; guest?: boolean } = {}) {
  const orders = new Map<string, Record<string, unknown>>();
  const repo = {
    findOrder: jest.fn((userId: string, key: string) =>
      Promise.resolve(orders.get(`${userId}:${key}`) ?? null),
    ),
    insertOrder: jest.fn((row: Record<string, unknown>) => {
      orders.set(`${String(row.userId)}:${String(row.key)}`, { ...row });
      return Promise.resolve(row);
    }),
    updateOrder: jest.fn(
      (id: Types.ObjectId, patch: Record<string, unknown>) => {
        for (const [k, v] of orders) {
          if (String(v._id) === String(id)) {
            const next = { ...v, ...patch };
            orders.set(k, next);
            return Promise.resolve(next);
          }
        }
        return Promise.resolve(null);
      },
    ),
    deleteOrder: jest.fn(),
  };
  const wallet = {
    debitInSession: jest.fn(() =>
      Promise.resolve({
        transactionId: 'tx1',
        balanceAfter: 800,
        idempotentReplay: false,
      }),
    ),
    applyDebit: jest.fn(() =>
      Promise.resolve({ transactionId: 'tx2', balanceAfter: 800 }),
    ),
    applyCredit: jest.fn(),
    afterGrantCommit: jest.fn(),
    getBalances: jest.fn(() =>
      Promise.resolve({ data: { totalRc: 5000, totalRg: 2000 } }),
    ),
  };
  const analytics = { emit: jest.fn() };
  const store = {
    bundlesEnabled: jest.fn(() => Promise.resolve(opts.bundles ?? false)),
  };
  // authType 3 = Guest only; 0 = Google (signed up).
  const providers = {
    findActiveByUserId: jest.fn(() =>
      Promise.resolve(
        opts.guest ? [{ authType: 3 }] : [{ authType: 3 }, { authType: 0 }],
      ),
    ),
  };
  const svc = new StorePurchaseService(
    {} as never,
    repo as never,
    wallet as never,
    {} as never,
    store as never,
    {} as never,
    analytics as never,
    providers as never,
  );
  return { svc, repo, wallet, analytics, orders, store, providers };
}

const draft = (o: Partial<SpendDraft> = {}): SpendDraft => ({
  userId: USER,
  key: 'key-000001',
  sku: 'item:RIM-005',
  kind: 'item',
  itemCode: 'RIM-005',
  currency: 'RG',
  listPrice: 750,
  price: 750,
  deal: null,
  ...o,
});

describe('TC-827 · guests sign up before any RG spend (Authentication #5)', () => {
  beforeEach(() => {
    (tx.isMongoTransactionsEnabled as jest.Mock).mockReturnValue(true);
  });

  it('a guest who has not signed up: RG spend → 403 guest_must_link, nothing written', async () => {
    const { svc, repo, wallet, analytics } = setup({ guest: true });
    const apply = jest.fn(() => Promise.resolve([]));
    const err = await svc
      .spend(draft({ sku: 'plate:B-48276', kind: 'plate', price: 5 }), apply)
      .then(
        () => null,
        (e: { getStatus(): number; getResponse(): unknown }) => e,
      );
    expect(err?.getStatus()).toBe(403);
    expect(err?.getResponse()).toMatchObject({ code: 'guest_must_link' });
    expect(repo.insertOrder).not.toHaveBeenCalled();
    expect(wallet.debitInSession).not.toHaveBeenCalled();
    expect(wallet.applyDebit).not.toHaveBeenCalled();
    expect(apply).not.toHaveBeenCalled();
    expect(analytics.emit).not.toHaveBeenCalled();
  });

  it('a guest may still spend RC without signing up', async () => {
    const { svc, wallet } = setup({ guest: true });
    const r = await svc.spend(draft({ currency: 'RC', price: 400 }), () =>
      Promise.resolve([]),
    );
    expect(r.created).toBe(true);
    expect(wallet.debitInSession).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'RC', amount: 400 }),
      expect.anything(),
    );
  });

  it('a signed-up Captain (Google / Apple linked) spends RG', async () => {
    const { svc, wallet, providers } = setup();
    const r = await svc.spend(draft(), () => Promise.resolve([]));
    expect(r.created).toBe(true);
    expect(providers.findActiveByUserId).toHaveBeenCalledWith(USER, {
      authType: 1,
    });
    expect(wallet.debitInSession).toHaveBeenCalledTimes(1);
  });

  it('a replay of an order paid before sign-out still returns it (nothing charged)', async () => {
    const { svc, repo, wallet } = setup();
    await svc.spend(draft(), () => Promise.resolve([]));
    const guestAgain = setup({ guest: true });
    guestAgain.repo.findOrder = repo.findOrder;
    const again = await guestAgain.svc.spend(draft(), () =>
      Promise.resolve([]),
    );
    expect(again.created).toBe(false);
    expect(wallet.debitInSession).toHaveBeenCalledTimes(1);
    expect(guestAgain.wallet.debitInSession).not.toHaveBeenCalled();
  });
});

describe('M17 purchase pipeline (P6.7)', () => {
  beforeEach(() => {
    (tx.isMongoTransactionsEnabled as jest.Mock).mockReturnValue(true);
  });

  it('order + debit + grant run in one transaction, debit only', async () => {
    const { svc, repo, wallet, analytics } = setup();
    const apply = jest.fn(() =>
      Promise.resolve([
        { itemCode: 'RIM-005', assetType: 'rim', assetId: 5, kit: false },
      ]),
    );
    const r = await svc.spend(draft(), apply);
    expect(r.created).toBe(true);
    expect(tx.runInMongoTransaction).toHaveBeenCalled();
    const session = { id: 'session' };
    expect(repo.insertOrder).toHaveBeenCalledWith(
      expect.objectContaining({ status: StoreOrderStatus.PENDING }),
      session,
    );
    expect(wallet.debitInSession).toHaveBeenCalledWith(
      expect.objectContaining({ currency: 'RG', amount: 750, source: 'store' }),
      session,
    );
    expect(apply).toHaveBeenCalledWith(session);
    expect(r.order.status).toBe(StoreOrderStatus.COMPLETE);
    expect(wallet.applyCredit).not.toHaveBeenCalled();
    expect(analytics.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'currency_spend',
        params: expect.objectContaining({
          currency: 'RG',
          amount: 750,
          sink: 'accessory',
        }),
      }),
    );
  });

  it('a retry with the same key charges nothing', async () => {
    const { svc, wallet } = setup();
    const apply = jest.fn(() => Promise.resolve([]));
    await svc.spend(draft(), apply);
    const again = await svc.spend(draft(), apply);
    expect(again.created).toBe(false);
    expect(wallet.debitInSession).toHaveBeenCalledTimes(1);
    expect(apply).toHaveBeenCalledTimes(1);
  });

  it('a key reused for another item is refused', async () => {
    const { svc } = setup();
    await svc.spend(draft(), () => Promise.resolve([]));
    await expect(
      svc.spend(draft({ sku: 'item:RIM-006' }), () => Promise.resolve([])),
    ).rejects.toMatchObject({
      response: { code: 'IDEMPOTENCY_KEY_REUSED' },
    });
  });

  it('Battle Pass SKUs never carry a deal (Discount Engine #5)', async () => {
    const { svc, wallet } = setup();
    await expect(
      svc.spend(
        draft({
          sku: 'bp:BP1:premium_plus',
          deal: {
            id: 'x',
            instrument: 'daily_deal',
            pct: 25,
            startsAt: new Date(),
            endsAt: new Date(),
          },
        }),
        () => Promise.resolve([]),
      ),
    ).rejects.toMatchObject({ response: { code: 'NEVER_DISCOUNTED' } });
    expect(wallet.debitInSession).not.toHaveBeenCalled();
  });

  it('bundles (Car Set / Event Set) are refused while store.bundles_enabled is off', async () => {
    const off = setup();
    const set = draft({
      sku: 'event_set:EVT-1:BND-001',
      kind: 'event_set',
      itemCode: null,
    });
    await expect(
      off.svc.spend(set, () => Promise.resolve([])),
    ).rejects.toMatchObject({ response: { code: 'BUNDLES_PAUSED' } });
    await expect(
      off.svc.spend(draft({ sku: 'car_set:CAR-005', kind: 'item' }), () =>
        Promise.resolve([]),
      ),
    ).rejects.toMatchObject({ response: { code: 'BUNDLES_PAUSED' } });
    // M24's current Event Set SKU (set:BND-###:<eventId>) is a bundle too
    await expect(
      off.svc.spend(
        draft({
          sku: 'set:BND-001:ramadan_2027',
          kind: 'item',
          itemCode: null,
        }),
        () => Promise.resolve([]),
      ),
    ).rejects.toMatchObject({ response: { code: 'BUNDLES_PAUSED' } });
    expect(off.repo.insertOrder).not.toHaveBeenCalled();
    expect(off.wallet.debitInSession).not.toHaveBeenCalled();
    // single items never ask the switch
    await off.svc.spend(draft(), () => Promise.resolve([]));
    expect(off.store.bundlesEnabled).toHaveBeenCalledTimes(3);

    const on = setup({ bundles: true });
    const r = await on.svc.spend(set, () => Promise.resolve([]));
    expect(r.created).toBe(true);
    expect(on.wallet.debitInSession).toHaveBeenCalledTimes(1);
  });

  it('refuses a code the store does not sell with NOT_FOR_SALE before any write', async () => {
    const { svc, repo, wallet } = setup();
    await expect(svc.quote(USER, 'CAR-001-K1', 'RC')).rejects.toMatchObject({
      response: { code: 'NOT_FOR_SALE' },
    });
    await expect(
      svc.buyItem(USER, {
        itemCode: 'CAR-001-K1',
        currency: 'RC',
        idempotencyKey: 'key-kit-0001',
      }),
    ).rejects.toMatchObject({ response: { code: 'NOT_FOR_SALE' } });
    expect(repo.insertOrder).not.toHaveBeenCalled();
    expect(wallet.debitInSession).not.toHaveBeenCalled();
  });

  it('refuses bad keys, currencies and prices before any write', async () => {
    const { svc, repo } = setup();
    await expect(
      svc.spend(draft({ key: 'x' }), () => Promise.resolve([])),
    ).rejects.toMatchObject({ response: { code: 'BAD_IDEMPOTENCY_KEY' } });
    await expect(
      svc.spend(draft({ currency: 'USD' as never }), () => Promise.resolve([])),
    ).rejects.toMatchObject({ response: { code: 'CURRENCY_NOT_ACCEPTED' } });
    await expect(
      svc.spend(draft({ price: 0 }), () => Promise.resolve([])),
    ).rejects.toMatchObject({ response: { code: 'BAD_PRICE' } });
    expect(repo.insertOrder).not.toHaveBeenCalled();
  });

  it('without transactions a failed grant gives the debit back as a refund', async () => {
    (tx.isMongoTransactionsEnabled as jest.Mock).mockReturnValue(false);
    const { svc, wallet, orders } = setup();
    await expect(
      svc.spend(draft({ currency: 'RC', price: 2500, listPrice: 2500 }), () =>
        Promise.reject(new Error('grant failed')),
      ),
    ).rejects.toThrow('grant failed');
    expect(wallet.applyDebit).toHaveBeenCalledTimes(1);
    expect(wallet.applyCredit).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: 'RC',
        source: 'refund',
        amount: 2500,
      }),
    );
    expect([...orders.values()][0].status).toBe(StoreOrderStatus.REFUNDED);
  });

  it('the Battle Pass adapter spends RG at the pass price with no deal', async () => {
    const pipeline = {
      spend: jest.fn((_d: SpendDraft, fn: (s: unknown) => Promise<unknown>) =>
        fn('s').then(() => ({ order: { _id: 'o1' }, created: true })),
      ),
    };
    const adapter = new M17BattlePassPurchase(pipeline as never);
    const apply = jest.fn(() => Promise.resolve());
    const res = await adapter.spend(
      {
        userId: USER,
        passId: 'BP1',
        kind: 'premium_plus',
        tiers: 10,
        rg: 1450,
        sku: 'bp:BP1:premium_plus',
        idempotencyKey: 'bp-key-0001',
      },
      apply,
    );
    expect(res).toEqual({ orderId: 'o1', created: true });
    expect(pipeline.spend).toHaveBeenCalledWith(
      expect.objectContaining({
        currency: 'RG',
        price: 1450,
        listPrice: 1450,
        deal: null,
        kind: 'battle_pass',
        sku: 'bp:BP1:premium_plus',
      }),
      expect.any(Function),
    );
    expect(apply).toHaveBeenCalledWith('s');
  });
});
