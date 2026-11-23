import {
  AssetRarity,
  AssetType,
} from '../../assetData/schemas/assetData.schema';
import type { CatalogItem } from '../../catalog/catalog.data';
import {
  RENTALS_DEFAULTS,
  STORE_DEFAULTS,
  storeSchema,
} from '../../config/keys/store.schema';
import {
  canRent,
  canTestDrive,
  clampDriven,
  noticeLeadMs,
  rentPrice,
  rentPrices,
} from './rental-rules';

const car = (over: Partial<CatalogItem>): CatalogItem =>
  ({
    code: 'CAR-099',
    type: AssetType.CAR_SKIN,
    rarity: AssetRarity.EPIC,
    priceRg: 3000,
    priceRc: null,
    limited: false,
    ...over,
  }) as unknown as CatalogItem;

describe('G07 rental rules (Car Trial & Rental)', () => {
  describe('canRent (#4, #5; Store Design #11)', () => {
    it('Epic, Legendary and Royal cars on sale are rentable', () => {
      for (const rarity of [
        AssetRarity.EPIC,
        AssetRarity.LEGENDARY,
        AssetRarity.ROYAL,
      ]) {
        expect(canRent(car({ rarity }), null)).toBe(true);
      }
    });

    it('Rare cars are never rented (Test Drive + Buy only)', () => {
      expect(
        canRent(car({ rarity: AssetRarity.RARE, priceRc: 10000 }), null),
      ).toBe(false);
      expect(canRent(car({ rarity: AssetRarity.COMMON }), null)).toBe(false);
    });

    it('resting Epic+ cars stay rentable; Limited ones never', () => {
      expect(canRent(car({}), 'RESTING')).toBe(true);
      expect(canRent(car({ limited: true }), 'RESTING')).toBe(false);
      expect(canRent(car({ limited: true }), 'LIMITED_ENDED')).toBe(false);
    });

    it('a Limited car in its sale window is rentable', () => {
      expect(canRent(car({ limited: true }), null)).toBe(true);
    });

    it('never an unreleased or non-store car, never a non-car', () => {
      expect(canRent(car({}), 'NOT_RELEASED')).toBe(false);
      expect(canRent(car({}), 'NOT_FOR_SALE')).toBe(false);
      expect(canRent(car({ type: AssetType.RIM }), null)).toBe(false);
    });
  });

  describe('canTestDrive (Store Catalog #1)', () => {
    it('every car on sale, Rare too', () => {
      expect(canTestDrive(car({ rarity: AssetRarity.RARE }), null)).toBe(true);
      expect(canTestDrive(car({}), null)).toBe(true);
    });

    it('never resting or Limited outside its window', () => {
      expect(canTestDrive(car({}), 'RESTING')).toBe(false);
      expect(canTestDrive(car({ limited: true }), 'LIMITED_ENDED')).toBe(false);
    });
  });

  describe('prices (Rental Prices sheet, never discounted)', () => {
    it('Epic 150 / 360 / 650, Legendary 300 / 720 / 1,300, Royal 500 / 1,200 / 2,100', () => {
      const cfg = RENTALS_DEFAULTS;
      expect([1, 3, 7].map((d) => rentPrice(cfg, car({}), d))).toEqual([
        150, 360, 650,
      ]);
      expect(
        [1, 3, 7].map((d) =>
          rentPrice(cfg, car({ rarity: AssetRarity.LEGENDARY }), d),
        ),
      ).toEqual([300, 720, 1300]);
      expect(
        rentPrices(cfg, car({ rarity: AssetRarity.ROYAL, priceRg: 10000 })),
      ).toEqual({ d1: 500, d3: 1200, d7: 2100 });
    });

    it('≈ 5 / 12 / 20–22 % of the list price (GDD key point 3)', () => {
      for (const [rarity, list] of [
        [AssetRarity.EPIC, 3000],
        [AssetRarity.LEGENDARY, 6000],
        [AssetRarity.ROYAL, 10000],
      ] as const) {
        const p = rentPrices(RENTALS_DEFAULTS, car({ rarity }))!;
        expect(p.d1 / list).toBeCloseTo(0.05, 2);
        expect(p.d3 / list).toBeCloseTo(0.12, 2);
        expect(p.d7 / list).toBeGreaterThanOrEqual(0.2);
        expect(p.d7 / list).toBeLessThanOrEqual(0.22);
      }
    });

    it('no price for a Rare car or an unknown term', () => {
      expect(
        rentPrice(RENTALS_DEFAULTS, car({ rarity: AssetRarity.RARE }), 1),
      ).toBeNull();
      expect(rentPrice(RENTALS_DEFAULTS, car({}), 2)).toBeNull();
    });
  });

  describe('NT-015 lead time', () => {
    it('7-day rentals T-24h, 1- and 3-day rentals T-6h', () => {
      expect(noticeLeadMs(RENTALS_DEFAULTS, 7)).toBe(24 * 3_600_000);
      expect(noticeLeadMs(RENTALS_DEFAULTS, 3)).toBe(6 * 3_600_000);
      expect(noticeLeadMs(RENTALS_DEFAULTS, 1)).toBe(6 * 3_600_000);
    });
  });

  describe('Test Drive budget (Ashish 2026-10-22)', () => {
    it('adds the driven seconds reported', () => {
      expect(clampDriven(15, 16, 600)).toBe(15);
    });

    it('never more than the wall-clock time since the last report (+5 s)', () => {
      expect(clampDriven(600, 20, 600)).toBe(25);
    });

    it('never more than what is left; nothing for junk', () => {
      expect(clampDriven(30, 60, 12)).toBe(12);
      expect(clampDriven(-5, 60, 600)).toBe(0);
      expect(clampDriven(Number.NaN, 60, 600)).toBe(0);
    });
  });

  describe('store config `rentals`', () => {
    it('defaults: 10-min budget and the GDD table', () => {
      expect(STORE_DEFAULTS.rentals.test_drive_minutes).toBe(10);
      expect(STORE_DEFAULTS.rentals.prices.epic).toEqual({
        d1: 150,
        d3: 360,
        d7: 650,
      });
    });

    it('a saved payload without `rentals` reads the GDD defaults', () => {
      const { rentals: _drop, ...older } = STORE_DEFAULTS;
      const parsed = storeSchema.parse(older);
      expect(parsed.rentals).toEqual(RENTALS_DEFAULTS);
    });

    it('a longer term must cost more', () => {
      const bad = {
        ...STORE_DEFAULTS,
        rentals: {
          ...RENTALS_DEFAULTS,
          prices: {
            ...RENTALS_DEFAULTS.prices,
            epic: { d1: 400, d3: 360, d7: 650 },
          },
        },
      };
      expect(storeSchema.safeParse(bad).success).toBe(false);
    });
  });
});
