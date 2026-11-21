import { IAP_DEFAULTS, iapPriceChange, iapSchema } from './iap.schema';

describe('iap config key (M18 · Currency System › RG Packs)', () => {
  it('defaults are the signed-off ladder', () => {
    const cfg = iapSchema.parse(IAP_DEFAULTS);
    expect(
      cfg.packs.map((p) => [p.name.en, p.usd, p.rg, p.bonus_pct, p.flag]),
    ).toEqual([
      ['Handful', 0.99, 100, 0, null],
      ['Pouch', 4.99, 550, 9, null],
      ['Sack', 9.99, 1200, 19, 'popular'],
      ['Chest', 19.99, 2600, 29, null],
      ['Hoard', 49.99, 7000, 39, null],
      ['Treasury', 99.99, 15000, 49, 'best_value'],
    ]);
    expect(cfg.vip_bonus_pct).toBe(10);
    // Analytics EV-006 sku examples: rg_ + USD cents.
    expect(cfg.packs.map((p) => p.product_id)).toEqual([
      'rg_099',
      'rg_499',
      'rg_999',
      'rg_1999',
      'rg_4999',
      'rg_9999',
    ]);
  });

  it('the best RG per $ is the $99.99 pack (UIX-393: Best value there)', () => {
    const rate = IAP_DEFAULTS.packs.map((p) => p.rg / p.usd);
    expect(Math.max(...rate)).toBe(rate[5]);
  });

  it('rejects duplicate pack or product ids and unknown fields', () => {
    const dup = {
      ...IAP_DEFAULTS,
      packs: [IAP_DEFAULTS.packs[0], { ...IAP_DEFAULTS.packs[0] }],
    };
    expect(iapSchema.safeParse(dup).success).toBe(false);
    expect(iapSchema.safeParse({ ...IAP_DEFAULTS, rc_bonus: 5 }).success).toBe(
      false,
    );
  });

  it('any pack change needs LEAD approval', () => {
    expect(iapPriceChange(IAP_DEFAULTS, IAP_DEFAULTS)).toBeNull();
    const next = {
      ...IAP_DEFAULTS,
      packs: IAP_DEFAULTS.packs.map((p, i) =>
        i === 0 ? { ...p, rg: 120 } : p,
      ),
    };
    expect(iapPriceChange(next, IAP_DEFAULTS)).toMatch(/RG packs/);
  });
});
