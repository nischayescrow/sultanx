import {
  AssetRarity,
  AssetType,
} from '../../assetData/schemas/assetData.schema';
import { CATALOG_BY_CODE } from '../../catalog/catalog.data';
import { dealChecks, type DealCheckInput } from './deal-checks';

const DAY = 86_400_000;
const AT = new Date('2027-03-01T00:00:00.000+03:00');
const RIM = CATALOG_BY_CODE.get('RIM-005')!;

const input = (over: Partial<DealCheckInput> = {}): DealCheckInput => ({
  item: RIM,
  instrument: 'daily_deal',
  pct: 25,
  at: AT,
  inPool: true,
  resting: false,
  returned: false,
  earnedEdition: false,
  daysSinceDrop: 45,
  lastDealEnd: null,
  lastDealId: null,
  dealId: 'DSC-001:2027-03-01',
  otherDeal: null,
  othersOnDeal: 0,
  rgCatalog: 100,
  saleLive: false,
  carDealThisWeek: false,
  slotFixedWith: null,
  ...over,
});
const failed = (r: ReturnType<typeof dealChecks>) =>
  r.checks.filter((c) => !c.ok).map((c) => c.id);

describe('deal-checks (M26 ADM-12, Discount Engine)', () => {
  it('a healthy 25 % Daily Deal passes the board checks in order; price rounds down to 10 RG', () => {
    const r = dealChecks(input());
    expect(r.ok).toBe(true);
    expect(r.checks.map((c) => c.id)).toEqual([
      'band',
      'rg_pool',
      'age',
      'never',
      'cooldown',
      'deep',
      'car_week',
      'stacking',
      'share',
    ]);
    // e2e M17 worked example: 750 RG at 25 % → 560 RG.
    expect(r).toMatchObject({ listRg: 750, priceRg: 560 });
    expect(r.checks.at(-1)!.text).toBe('Catalog share after: 1% of 10%');
  });

  it('depth bands (#6): Daily Deal 20–30 %, Seasonal Sale 25–50 %', () => {
    expect(failed(dealChecks(input({ pct: 35 })))).toContain('band');
    expect(failed(dealChecks(input({ pct: 19 })))).toContain('band');
    const sale = (pct: number) =>
      dealChecks(
        input({ instrument: 'seasonal_sale', pct, daysSinceDrop: 120 }),
      );
    expect(sale(50).ok).toBe(true);
    expect(failed(sale(55))).toContain('band');
  });

  it('30 days / debut (#2) and the 50 % tier (#7: 40–50 % needs 90+ days)', () => {
    expect(failed(dealChecks(input({ daysSinceDrop: 29 })))).toEqual(['age']);
    const deep = dealChecks(
      input({ instrument: 'seasonal_sale', pct: 40, daysSinceDrop: 60 }),
    );
    expect(failed(deep)).toEqual(['deep']);
    expect(
      dealChecks(
        input({ instrument: 'seasonal_sale', pct: 40, daysSinceDrop: 90 }),
      ).ok,
    ).toBe(true);
  });

  it('never: Royal, Limited, Earned Edition, resting (#1, #3); Re-Drop at full price (#4); RC-only', () => {
    const royal = { ...RIM, rarity: AssetRarity.ROYAL };
    expect(failed(dealChecks(input({ item: royal })))).toEqual(['never']);
    expect(
      failed(dealChecks(input({ item: { ...RIM, limited: true } }))),
    ).toEqual(['never']);
    expect(failed(dealChecks(input({ earnedEdition: true })))).toEqual([
      'never',
    ]);
    expect(failed(dealChecks(input({ resting: true })))).toEqual(['never']);
    expect(failed(dealChecks(input({ returned: true })))).toEqual(['returned']);
    const rcOnly = dealChecks(input({ item: { ...RIM, priceRg: null } }));
    expect(failed(rcOnly)).toEqual(['rg_pool']);
    expect(rcOnly.priceRg).toBeNull();
  });

  it('60-day cooldown across instruments (#8), not against the same sale', () => {
    const recent = new Date(AT.getTime() - 59 * DAY);
    expect(
      failed(dealChecks(input({ lastDealEnd: recent, lastDealId: 'SAL-01' }))),
    ).toEqual(['cooldown']);
    expect(
      dealChecks(
        input({
          lastDealEnd: new Date(AT.getTime() - 60 * DAY),
          lastDealId: 'SAL-01',
        }),
      ).ok,
    ).toBe(true);
    expect(
      dealChecks(
        input({
          instrument: 'seasonal_sale',
          dealId: 'SAL-01',
          lastDealEnd: recent,
          lastDealId: 'SAL-01',
        }),
      ).ok,
    ).toBe(true);
  });

  it('no stacking (#10) names the other deal', () => {
    const r = dealChecks(input({ otherDeal: 'SAL-02' }));
    expect(failed(r)).toEqual(['stacking']);
    expect(r.checks.find((c) => c.id === 'stacking')!.text).toMatch(/SAL-02$/);
  });

  it('catalog share (#9): 10 %, or 30 % during a sale', () => {
    expect(failed(dealChecks(input({ othersOnDeal: 10 })))).toEqual(['share']);
    expect(dealChecks(input({ othersOnDeal: 9 })).ok).toBe(true);
    const inSale = dealChecks(input({ othersOnDeal: 20, saleLive: true }));
    expect(inSale.ok).toBe(true);
    expect(inSale.shareCapPct).toBe(30);
  });

  it('a car is the Daily Deal at most once a week (#15); a fixed day slot is reported', () => {
    const car = { ...RIM, code: 'CAR-010', type: AssetType.CAR_SKIN };
    const r = dealChecks(input({ item: car, carDealThisWeek: true }));
    expect(failed(r)).toEqual(['car_week']);
    expect(dealChecks(input({ item: car })).checks.map((c) => c.id)).toContain(
      'car_week',
    );
    // A5: listed (and passing) for any Daily Deal; not on a Seasonal Sale.
    expect(failed(dealChecks(input({ carDealThisWeek: true })))).toEqual([]);
    expect(
      dealChecks(
        input({ instrument: 'seasonal_sale', daysSinceDrop: 120 }),
      ).checks.map((c) => c.id),
    ).not.toContain('car_week');
    expect(failed(dealChecks(input({ slotFixedWith: 'UGL-005' })))).toEqual([
      'slot_fixed',
    ]);
  });
});
