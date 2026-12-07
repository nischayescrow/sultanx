import {
  SUBSCRIPTIONS_DEFAULTS,
  normalizeSubscriptionKind,
  subStatusOf,
  subscriptionsPriceChange,
  subscriptionsSchema,
} from './subscriptions.schema';

const clone = () =>
  JSON.parse(
    JSON.stringify(SUBSCRIPTIONS_DEFAULTS),
  ) as typeof SUBSCRIPTIONS_DEFAULTS;

describe('M19 subscriptions config', () => {
  it('defaults = the signed-off products (Subscriptions overview, #1–2, #6)', () => {
    const cfg = subscriptionsSchema.parse(SUBSCRIPTIONS_DEFAULTS);
    const by = Object.fromEntries(cfg.products.map((p) => [p.kind, p]));
    // Falcon $4.99/wk: 250 + 75 × 6 = 700 RG
    expect(by.falcon).toMatchObject({
      usd: 4.99,
      period: 'week',
      instant_rg: 250,
      daily_rg: 75,
      claims: 6,
    });
    expect(by.falcon.instant_rg + by.falcon.daily_rg * by.falcon.claims).toBe(
      700,
    );
    // Royal $14.99/mo: 750 + 50 × 30 = 2,250 RG every term
    expect(by.royal).toMatchObject({
      usd: 14.99,
      period: 'month',
      instant_rg: 750,
      daily_rg: 50,
      claims: 30,
    });
    expect(by.royal.instant_rg + by.royal.daily_rg * by.royal.claims).toBe(
      2250,
    );
    // VIP $9.99/mo, no currency
    expect(by.vip).toMatchObject({
      usd: 9.99,
      period: 'month',
      instant_rg: 0,
      daily_rg: 0,
      claims: 0,
    });
    expect(cfg.offer_card).toEqual({
      min_matches: 20,
      every_days: 7,
      dismiss_days: 14,
    });
    // BF15b (#7): one-month Season 1 = member car only; Season 2 car CAR-M02 (#21), Rims (RIM-M01) from Season 2 month 2
    expect(cfg.member_rewards).toEqual([
      { season: 1, car_code: 'CAR-M01', accessory_code: null },
      { season: 2, car_code: 'CAR-M02', accessory_code: 'RIM-M01' },
    ]);
  });

  it('VIP can never grant RG (Subscriptions #6)', () => {
    const cfg = clone();
    cfg.products[2].instant_rg = 100;
    expect(subscriptionsSchema.safeParse(cfg).success).toBe(false);
  });

  it('a vault needs daily claims', () => {
    const cfg = clone();
    cfg.products[0].claims = 0;
    expect(subscriptionsSchema.safeParse(cfg).success).toBe(false);
  });

  it('Server & Backend #13: old circle / sultans_circle kinds are read as vip', () => {
    for (const old of ['circle', 'sultans_circle', 'CIRCLE', 'vip']) {
      expect(normalizeSubscriptionKind(old)).toBe('vip');
    }
    expect(normalizeSubscriptionKind('royal')).toBe('royal');
    expect(normalizeSubscriptionKind('gold')).toBeNull();
    const cfg = clone() as unknown as { products: { kind: string }[] };
    cfg.products[2].kind = 'circle';
    const parsed = subscriptionsSchema.parse(cfg);
    expect(parsed.products[2].kind).toBe('vip');
  });

  it('sub_status values: vip leads, vaults follow (Analytics; aliases above)', () => {
    expect(subStatusOf([])).toBe('none');
    expect(subStatusOf(['falcon'])).toBe('falcon');
    expect(subStatusOf(['falcon', 'royal'])).toBe('both');
    expect(subStatusOf(['vip'])).toBe('vip');
    expect(subStatusOf(['vip', 'royal'])).toBe('vip+royal');
  });

  it('member rewards: only catalog member cars and never-sold rims / exhaust / underglow', () => {
    const cfg = clone();
    cfg.member_rewards = [
      { season: 1, car_code: 'CAR-018', accessory_code: null },
    ];
    expect(subscriptionsSchema.safeParse(cfg).success).toBe(false);
    cfg.member_rewards = [
      { season: 1, car_code: 'CAR-M01', accessory_code: 'TRL-001' },
    ];
    expect(subscriptionsSchema.safeParse(cfg).success).toBe(false);
    cfg.member_rewards = [
      { season: 1, car_code: 'CAR-M01', accessory_code: null },
      { season: 1, car_code: null, accessory_code: null },
    ];
    expect(subscriptionsSchema.safeParse(cfg).success).toBe(false);
  });

  it('a product change is a price change; card / member rewards are not', () => {
    const next = clone();
    next.offer_card.every_days = 5;
    expect(subscriptionsPriceChange(next, SUBSCRIPTIONS_DEFAULTS)).toBeNull();
    next.products[1].usd = 12.99;
    expect(subscriptionsPriceChange(next, SUBSCRIPTIONS_DEFAULTS)).toMatch(
      /Subscriptions/,
    );
  });
});
