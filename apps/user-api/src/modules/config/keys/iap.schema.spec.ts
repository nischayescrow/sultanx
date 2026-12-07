import {
  IAP_DEFAULTS,
  iapPriceChange,
  iapSchema,
  packBonusRg,
} from './iap.schema';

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

  it('BF12: Bonus RG per pack is the GDD column (pack RG − price × 101), stored, part of rg', () => {
    const cfg = iapSchema.parse(IAP_DEFAULTS);
    expect(cfg.packs.map((p) => [p.name.en, p.bonus_rg])).toEqual([
      ['Handful', 0],
      ['Pouch', 46],
      ['Sack', 191],
      ['Chest', 581],
      ['Hoard', 1951],
      ['Treasury', 4901],
    ]);
    for (const p of cfg.packs) {
      expect(p.bonus_rg).toBe(p.rg - Math.round(p.usd * 101));
      expect(p.bonus_rg!).toBeLessThan(p.rg);
    }
  });

  it('BF12: a config saved before bonus_rg keeps validating; the pack id default fills {bonus_rg}', () => {
    const old = {
      ...IAP_DEFAULTS,
      packs: IAP_DEFAULTS.packs.map(({ bonus_rg: _b, ...p }) => p),
    };
    const cfg = iapSchema.parse(old);
    expect(cfg.packs.map((p) => packBonusRg(p))).toEqual([
      0, 46, 191, 581, 1951, 4901,
    ]);
    expect(packBonusRg({ id: 'promo', bonus_rg: undefined })).toBe(0);
    expect(packBonusRg({ id: 'sack', bonus_rg: 200 })).toBe(200);
  });

  it('BF12: a Bonus RG of the whole pack or more is refused', () => {
    const bad = {
      ...IAP_DEFAULTS,
      packs: IAP_DEFAULTS.packs.map((p, i) =>
        i === 1 ? { ...p, bonus_rg: p.rg } : p,
      ),
    };
    expect(iapSchema.safeParse(bad).success).toBe(false);
  });
});
