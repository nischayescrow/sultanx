import { CONFIG_REGISTRY } from '../../config/keys/registry';
import {
  EARNED_EDITIONS_DEFAULTS,
  earnedEditionPriceChange,
  earnedEditionsSchema,
} from '../../config/keys/earned-editions.schema';
import { STORE_DEFAULTS } from '../../config/keys/store.schema';
import { UserRole } from '../../user/schemas/user.schema';
import { StorePurchaseService } from '../purchase/store-purchase.service';
import { priceOf, staticallyDiscountable, type Deal } from './discount';
import { asSold, earnedOverlay } from './earned-editions';
import { StoreContextService } from './store-context.service';
import { releaseIndex, storeItem } from './store-items';
import { toCard } from './store-views';

/** M21 · STO-28 Earned Editions (Store Catalog #4, Categories #25, Maulik §37 / §38). */

const ROW = { item: 'TRL-005', price_rc: 7500 };
const parse = (items: unknown[]) => earnedEditionsSchema.safeParse({ items });
const messages = (items: unknown[]) => {
  const r = parse(items);
  return r.success ? [] : r.error.issues.map((i) => i.message);
};
const STORE_DAY = new Date('2027-02-20T08:00:00.000Z');
const deal = (pct = 30): Deal => ({
  id: 'SAL-01',
  instrument: 'seasonal_sale',
  pct,
  startsAt: new Date('2027-02-19T00:00:00Z'),
  endsAt: new Date('2027-02-23T00:00:00Z'),
});

describe('M21 earned_editions config key', () => {
  it('is empty by default, edited by Live Ops, prices need LEAD approval', () => {
    expect(EARNED_EDITIONS_DEFAULTS).toEqual({ items: [] });
    expect(parse([]).success).toBe(true);
    const def = CONFIG_REGISTRY.earned_editions;
    expect(def.defaults).toEqual({ items: [] });
    expect(def.editors).toEqual([UserRole.LIVE_OPS]);
    expect(earnedEditionPriceChange({ items: [ROW] }, { items: [ROW] })).toBe(
      null,
    );
    expect(earnedEditionPriceChange({ items: [ROW] }, { items: [] })).toBe(
      'Earned Edition prices',
    );
    expect(
      earnedEditionPriceChange(
        { items: [{ ...ROW, price_rc: 8000 }] },
        { items: [ROW] },
      ),
    ).toBe('Earned Edition prices');
  });

  it('takes a Drift Trail, Decal or Name Frame store item at 5,000–10,000 RC', () => {
    expect(parse([ROW]).success).toBe(true);
    expect(parse([{ item: 'TRL-005', price_rc: 5000 }]).success).toBe(true);
    expect(parse([{ item: 'TRL-005', price_rc: 10000 }]).success).toBe(true);
    expect(parse([{ item: 'TRL-005', price_rc: 4999 }]).success).toBe(false);
    expect(parse([{ item: 'TRL-005', price_rc: 10001 }]).success).toBe(false);
    expect(parse([{ item: 'TRL-005', price_rc: 7500.5 }]).success).toBe(false);
  });

  it('is RC only: an RG price or any other field is refused', () => {
    expect(parse([{ ...ROW, price_rg: 500 }]).success).toBe(false);
    expect(parse([{ item: 'TRL-005' }]).success).toBe(false);
  });

  it('refuses other categories, never-sold items, unknown ids and repeats; TRL-001 (asset id 0) is allowed since BF9', () => {
    expect(messages([{ item: 'RIM-003', price_rc: 6000 }])[0]).toMatch(
      /not a Drift Trail, Decal or Name Frame/,
    );
    expect(messages([{ item: 'NFR-005', price_rc: 6000 }])[0]).toMatch(
      /never sold in the store/,
    );
    expect(parse([{ item: 'TRL-001', price_rc: 6000 }]).success).toBe(true);
    expect(messages([{ item: 'TRL-999', price_rc: 6000 }])[0]).toMatch(
      /not in the catalog/,
    );
    expect(messages([ROW, { ...ROW, price_rc: 8000 }])).toContain(
      'TRL-005 is listed twice',
    );
  });
});

describe('M21 Earned Edition store overlay', () => {
  const earned = earnedOverlay({ items: [ROW] });
  const ee = earned.get('TRL-005')!;

  it('sells the listed item RC only at its row price, same rarity, Earned badge', () => {
    const shelf = storeItem('TRL-005')!;
    expect(shelf.priceRg).toBe(1000);
    expect(ee).toMatchObject({
      code: 'TRL-005',
      name: shelf.name,
      rarity: shelf.rarity,
      earnedEdition: true,
      priceRc: 7500,
      priceRg: null,
    });
    // The static catalog row is untouched.
    expect(storeItem('TRL-005')!.priceRg).toBe(1000);
    expect(storeItem('TRL-005')!.earnedEdition).toBe(false);
    expect(asSold(earned, shelf)).toBe(ee);
    const rim = storeItem('RIM-003')!;
    expect(asSold(earned, rim)).toBe(rim);
  });

  it('is never discounted: no RG price, deals ignored', () => {
    expect(staticallyDiscountable(ee)).toBe(false);
    expect(priceOf(ee, 'RG', deal())).toBeNull();
    expect(priceOf(ee, 'RC', deal())).toEqual({
      list: 7500,
      price: 7500,
      deal: null,
    });
    const card = toCard(ee, deal(), 'EARNED', false);
    expect(card).toMatchObject({
      itemCode: 'TRL-005',
      earnedEdition: true,
      priceRc: 7500,
      priceRg: null,
      listRg: null,
      deal: null,
      tag: 'EARNED',
    });
  });

  it('skips a row that is no longer a store item', () => {
    const skipped = earnedOverlay({
      items: [{ item: 'NFR-005', price_rc: 6000 }, ROW],
    });
    expect([...skipped.keys()]).toEqual(['TRL-005']);
  });
});

describe('M21 Earned Edition in the store context (Discount Engine #5)', () => {
  /** A Seasonal Sale day, 77 days past the launch drop (TRL-005 is 30+ days old). */
  const SALE_DAY = new Date('2027-03-25T08:00:00.000Z');
  const dayKey = (d: Date) => d.toISOString().slice(0, 10);
  const startOfDay = (d: Date) => new Date(`${dayKey(d)}T00:00:00.000Z`);

  const setup = (opts: { dailyOverride?: boolean } = {}) => {
    const slots = new Map<string, Record<string, unknown>>();
    const repo = {
      archiveRows: jest.fn(() => Promise.resolve([])),
      statsFor: jest.fn(() => Promise.resolve([])),
      findSlot: jest.fn((slot: string, period: string) =>
        Promise.resolve(slots.get(`${slot}:${period}`) ?? null),
      ),
      insertSlot: jest.fn((row: Record<string, unknown>) => {
        slots.set(`${String(row.slot)}:${String(row.period)}`, row);
        return Promise.resolve({ row, created: true });
      }),
      slotsSince: jest.fn(() => Promise.resolve([])),
      markShared: jest.fn(() => Promise.resolve()),
      markDeal: jest.fn(() => Promise.resolve()),
    };
    const store = {
      ...STORE_DEFAULTS,
      redrops: [],
      sales: opts.dailyOverride
        ? []
        : [
            {
              id: 'SAL-90',
              name: 'Test Sale',
              starts_at: '2027-03-24T00:00:00.000Z',
              ends_at: '2027-03-28T00:00:00.000Z',
              items: [{ item: 'TRL-005', pct: 30 }],
            },
          ],
      daily_deal: {
        ...STORE_DEFAULTS.daily_deal,
        enabled: Boolean(opts.dailyOverride),
        overrides: opts.dailyOverride
          ? [{ day: dayKey(SALE_DAY), item: 'TRL-005', depth_pct: 25 }]
          : [],
      },
    };
    let earned: { items: { item: string; price_rc: number }[] } = {
      items: [],
    };
    const config = {
      get: jest.fn((k: string) =>
        Promise.resolve(k === 'earned_editions' ? earned : store),
      ),
    };
    const clock = {
      now: () => SALE_DAY,
      dayKey,
      startOfDay,
      startOfNextDay: (d: Date) =>
        new Date(startOfDay(d).getTime() + 86_400_000),
    };
    const svc = new StoreContextService(
      repo as never,
      config as never,
      clock as never,
    );
    return {
      svc,
      list: (items: typeof earned.items) => {
        earned = { items };
      },
    };
  };

  it('a sale row written before the listing no longer discounts it', async () => {
    const { svc, list } = setup();
    const before = await svc.context();
    expect(before.deals.get('TRL-005')?.pct).toBe(30);
    expect(before.sale?.codes).toContain('TRL-005');
    expect(before.earned.size).toBe(0);

    list([ROW]);
    const after = await svc.context();
    expect(after.deals.has('TRL-005')).toBe(false);
    expect(after.sale?.codes ?? []).not.toContain('TRL-005');
    const souk = after.soukPool.find((i) => i.code === 'TRL-005');
    expect(souk).toMatchObject({
      earnedEdition: true,
      priceRc: 7500,
      priceRg: null,
    });
    expect(after.earned.get('TRL-005')).toBe(souk);
  });

  it('is never the Daily Deal, even when the day row picked it before the listing', async () => {
    const { svc, list } = setup({ dailyOverride: true });
    const before = await svc.context();
    expect(before.dailyDeal?.code).toBe('TRL-005');
    expect(before.deals.get('TRL-005')?.pct).toBe(25);

    list([ROW]);
    const ctx = await svc.context();
    expect(ctx.dailyDeal).toBeNull();
    expect(ctx.deals.has('TRL-005')).toBe(false);
  });
});

describe('M21 Earned Edition price on the purchase pipeline (STO-11 quote)', () => {
  const setup = (rows: { item: string; price_rc: number }[], deals = {}) => {
    const ctx = {
      now: STORE_DAY,
      rel: releaseIndex(STORE_DEFAULTS.drops),
      resting: new Map(),
      redropCodes: new Set(),
      deals: new Map(Object.entries(deals)),
      earned: earnedOverlay({ items: rows }),
    };
    const wallet = {
      getBalances: jest.fn(() =>
        Promise.resolve({ data: { totalRc: 9000, totalRg: 2000 } }),
      ),
    };
    const redis = { set: jest.fn(() => Promise.resolve()) };
    const svc = new StorePurchaseService(
      {} as never,
      {} as never,
      wallet as never,
      {} as never,
      { context: jest.fn(() => Promise.resolve(ctx)) } as never,
      redis as never,
      { emit: jest.fn() } as never,
      {
        findActiveByUserId: jest.fn(() => Promise.resolve([{ authType: 0 }])),
      } as never,
    );
    return { svc, redis };
  };

  it('quotes the row price in RC and refuses RG (CURRENCY_NOT_ACCEPTED)', async () => {
    const { svc, redis } = setup([ROW], { 'TRL-005': deal() });
    const q = await svc.quote('u1', 'TRL-005', 'RC');
    expect(q.data).toMatchObject({
      itemCode: 'TRL-005',
      currency: 'RC',
      price: 7500,
      listPrice: 7500,
      deal: null,
      short: 0,
      balanceAfter: 1500,
    });
    expect(redis.set).toHaveBeenCalledWith(
      expect.stringMatching(/^store:quote:/),
      { userId: 'u1', itemCode: 'TRL-005', currency: 'RC', price: 7500 },
      600,
    );
    await expect(svc.quote('u1', 'TRL-005', 'RG')).rejects.toMatchObject({
      response: { code: 'CURRENCY_NOT_ACCEPTED' },
    });
  });

  it('without a row the item keeps its shelf price (1,000 RG, no RC)', async () => {
    const { svc } = setup([]);
    const q = await svc.quote('u1', 'TRL-005', 'RG');
    expect(q.data).toMatchObject({ currency: 'RG', price: 1000 });
    await expect(svc.quote('u1', 'TRL-005', 'RC')).rejects.toMatchObject({
      response: { code: 'CURRENCY_NOT_ACCEPTED' },
    });
  });
});
