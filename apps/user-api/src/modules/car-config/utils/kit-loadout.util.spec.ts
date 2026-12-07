import { CATALOG_BY_CODE, type CatalogItem } from '../../catalog/catalog.data';
import { kitItemsOf, kitLoadoutOf } from './kit-loadout.util';

const car = (code: string) => CATALOG_BY_CODE.get(code) as CatalogItem;

describe('kit loadout (BF9 §39, Car Instance & Kit #5)', () => {
  it('CAR-001 kit is K1 Stallion Standard Rims (5011) + K2 Neon Underglow (5012)', () => {
    expect(kitItemsOf(car('CAR-001')).map((k) => [k.code, k.type, k.assetId])).toEqual([
      ['CAR-001-K1', 'rim', 5011],
      ['CAR-001-K2', 'neon_underglow', 5012],
    ]);
  });

  it('installs the CAR-001 kit on rims + underglow, no decals', () => {
    expect(kitLoadoutOf(car('CAR-001'), [])).toEqual({
      eqpDecals: [],
      eqpRims: 5011,
      eqpUnderglow: 5012,
    });
  });

  it('a car with no kit gives an empty loadout', () => {
    const noKit = { ...car('CAR-001'), kit: [] } as CatalogItem;
    expect(kitItemsOf(noKit)).toEqual([]);
    expect(kitLoadoutOf(noKit, [])).toEqual({ eqpDecals: [] });
  });
});
