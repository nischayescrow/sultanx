import { Types } from 'mongoose';
import { StorePurchaseService } from './store-purchase.service';
import { PRICE_VERSION, priceVersion } from '../front/price-version';
import { toCard } from '../front/store-views';
import { storeItem } from '../front/store-items';
import type { Deal } from '../front/discount';

jest.mock('@/common/mongo/transaction.util', () => ({
  isMongoTransactionsEnabled: jest.fn(() => true),
  runInMongoTransaction: jest.fn((_c: unknown, fn: (s: unknown) => unknown) =>
    fn({ id: 'session' }),
  ),
}));

/**
 * BF12 · STO-11b (Store Catalog #12): the client sends the price version it
 * saw, never a price; a different price now is refused with PRICE_CHANGED
 * (nothing charged); a buy with the new version charges it once.
 */
const USER = new Types.ObjectId().toHexString();
const ITEM = 'RIM-005'; // Rare rim: 750 RG list, 25 % Daily Deal → 560 RG

function setup() {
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
    incPurchase: jest.fn(() => Promise.resolve()),
  };
  const bal = { totalRc: 0, totalRg: 2000 };
  const wallet = {
    debitInSession: jest.fn((d: { amount: number }) => {
      bal.totalRg -= d.amount;
      return Promise.resolve({
        transactionId: 'tx1',
        balanceAfter: bal.totalRg,
        idempotentReplay: false,
      });
    }),
    applyDebit: jest.fn(),
    applyCredit: jest.fn(),
    afterGrantCommit: jest.fn(),
    getBalances: jest.fn(() => Promise.resolve({ data: { ...bal } })),
  };
  let deal: Deal | null = null;
  const store = {
    context: jest.fn(() =>
      Promise.resolve({
        earned: new Map(),
        rel: { releasedAt: () => new Date(0), launch: new Date(0) },
        now: new Date(),
        resting: new Map(),
        redropCodes: new Set(),
        deals: new Map(deal ? [[ITEM, deal]] : []),
        cycle: 1,
        drop: null,
      }),
    ),
    bundlesEnabled: jest.fn(() => Promise.resolve(false)),
  };
  const grants = {
    owns: jest.fn(() => Promise.resolve(false)),
    decalGeometry: jest.fn(() => Promise.resolve([])),
    grant: jest.fn(() =>
      Promise.resolve([{ itemCode: ITEM, assetType: 'rim', assetId: 5 }]),
    ),
    afterCommit: jest.fn(() => Promise.resolve()),
  };
  const quotes = new Map<string, string>();
  const redis = {
    set: jest.fn((k: string, v: unknown) => {
      quotes.set(k, JSON.stringify(v));
      return Promise.resolve();
    }),
    get: jest.fn((k: string) => Promise.resolve(quotes.get(k) ?? null)),
  };
  const svc = new StorePurchaseService(
    {} as never,
    repo as never,
    wallet as never,
    grants as never,
    store as never,
    redis as never,
    { emit: jest.fn() } as never,
    {
      findActiveByUserId: jest.fn(() => Promise.resolve([{ authType: 0 }])),
    } as never,
  );
  const setDeal = (pct: number | null) => {
    deal = pct
      ? {
          id: 'DD-test',
          instrument: 'daily_deal',
          pct,
          endsAt: new Date(Date.now() + 86_400_000),
        }
      : null;
  };
  return { svc, repo, wallet, grants, bal, setDeal, orders };
}

const refusal = (e: unknown) =>
  (
    e as { getStatus(): number; getResponse(): Record<string, unknown> }
  ).getResponse();

describe('BF12 · STO-11b price changed (Store Catalog #12)', () => {
  it('every card carries an opaque version per currency, never derived on the client', () => {
    const card = toCard(storeItem(ITEM)!, null, null, false);
    expect(card.priceRg).toBe(750);
    expect(card.priceVersionRg).toMatch(PRICE_VERSION);
    expect(card.priceVersionRg).toBe(priceVersion(ITEM, 'RG', 750));
    expect(card.priceVersionRc).toBe(
      card.priceRc === null ? null : priceVersion(ITEM, 'RC', card.priceRc),
    );
    // A different price is a different version (a live deal → 560 RG).
    const dealCard = toCard(
      storeItem(ITEM)!,
      { id: 'd', instrument: 'daily_deal', pct: 25, endsAt: new Date() },
      null,
      false,
    );
    expect(dealCard.priceRg).toBe(560);
    expect(dealCard.priceVersionRg).not.toBe(card.priceVersionRg);
  });

  it('a version mismatch is refused with PRICE_CHANGED + the new price and version; nothing is charged', async () => {
    const { svc, repo, wallet, grants, bal, setDeal } = setup();
    const seen = priceVersion(ITEM, 'RG', 750); // the item as the player opened it
    setDeal(25); // the price changes before Buy
    let err: unknown;
    try {
      await svc.buyItem(USER, {
        itemCode: ITEM,
        currency: 'RG',
        idempotencyKey: 'bf12-key-0001',
        priceVersion: seen,
      });
    } catch (e) {
      err = e;
    }
    expect((err as { getStatus(): number }).getStatus()).toBe(409);
    expect(refusal(err)).toEqual({
      code: 'PRICE_CHANGED',
      message: 'The price changed',
      itemCode: ITEM,
      currency: 'RG',
      price: 560,
      listPrice: 750,
      priceVersion: priceVersion(ITEM, 'RG', 560),
    });
    expect(repo.insertOrder).not.toHaveBeenCalled();
    expect(wallet.debitInSession).not.toHaveBeenCalled();
    expect(grants.grant).not.toHaveBeenCalled();
    expect(bal.totalRg).toBe(2000);

    // The quote checks the same version (STO-11 opens only on the price seen).
    await expect(svc.quote(USER, ITEM, 'RG', seen)).rejects.toMatchObject({
      response: { code: 'PRICE_CHANGED', price: 560 },
    });
  });

  it('Confirm with the new version buys once at the new price; a retry charges nothing', async () => {
    const { svc, wallet, grants, bal, setDeal, orders } = setup();
    setDeal(25);
    const fresh = priceVersion(ITEM, 'RG', 560); // from the PRICE_CHANGED answer
    const buy = () =>
      svc.buyItem(USER, {
        itemCode: ITEM,
        currency: 'RG',
        idempotencyKey: 'bf12-key-0001', // the refused attempt's key: nothing was written
        priceVersion: fresh,
      });
    const first = await buy();
    expect(first.data).toMatchObject({ replay: false, price: 560 });
    expect(bal.totalRg).toBe(2000 - 560);
    const again = await buy();
    expect(again.data.replay).toBe(true);
    expect(bal.totalRg).toBe(2000 - 560);
    expect(wallet.debitInSession).toHaveBeenCalledTimes(1);
    expect(grants.grant).toHaveBeenCalledTimes(1);
    expect(orders.size).toBe(1);
  });

  it('the quote returns the version of its price; buying with it and the quote id goes through', async () => {
    const { svc, bal } = setup();
    const q = await svc.quote(USER, ITEM, 'RG', priceVersion(ITEM, 'RG', 750));
    expect(q.data).toMatchObject({
      price: 750,
      priceVersion: priceVersion(ITEM, 'RG', 750),
    });
    const r = await svc.buyItem(USER, {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: 'bf12-key-0002',
      quoteId: q.data.quoteId,
      priceVersion: q.data.priceVersion,
    });
    expect(r.data.price).toBe(750);
    expect(bal.totalRg).toBe(1250);
  });

  it('a quote whose price moved is refused with the new version too', async () => {
    const { svc, setDeal, wallet } = setup();
    const q = await svc.quote(USER, ITEM, 'RG');
    setDeal(25);
    await expect(
      svc.buyItem(USER, {
        itemCode: ITEM,
        currency: 'RG',
        idempotencyKey: 'bf12-key-0003',
        quoteId: q.data.quoteId,
      }),
    ).rejects.toMatchObject({
      response: {
        code: 'PRICE_CHANGED',
        price: 560,
        priceVersion: priceVersion(ITEM, 'RG', 560),
      },
    });
    expect(wallet.debitInSession).not.toHaveBeenCalled();
  });

  it('no version sent (pre-BF12 client) keeps the M17 behaviour', async () => {
    const { svc, setDeal } = setup();
    setDeal(25);
    const r = await svc.buyItem(USER, {
      itemCode: ITEM,
      currency: 'RG',
      idempotencyKey: 'bf12-key-0004',
    });
    expect(r.data.price).toBe(560);
  });
});
