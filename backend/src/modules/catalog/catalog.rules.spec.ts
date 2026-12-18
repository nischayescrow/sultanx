import { AssetType } from '../assetData/schemas/assetData.schema';
import {
  CATALOG,
  CATALOG_BY_CODE,
  DAILY_EXCLUSIVE_CODES,
  STARTER_CATALOG_CODES,
  catalogItem,
  photoPackOf,
  virtualRowByRef,
  DEFAULT_PLATE_ASSET_ID,
} from './catalog.data';
import { checkCatalog, isComplete, isSellable } from './catalog.rules';
import { storeItem } from '../store/front/store-items';

describe('M15 catalog (item master)', () => {
  const check = checkCatalog(CATALOG.items);

  it('passes every catalog rule (ids, currencies, kits, never-sold)', () => {
    expect(check.errors).toEqual([]);
  });

  it('every Store Catalog price sits in its Categories band (Ashish §22, 2026-11-17)', () => {
    // A new deviation must be reported to Ashish, not changed here.
    expect(check.bandNotes).toEqual([]);
  });

  it('photo packs: build photos 0–5 Desert (+1 to make), 6–11 Racing, 12–15 Royal (+2 to make) (Ashish 2026-11-18)', () => {
    expect(catalogItem('PHO-001')).toMatchObject({
      name: 'Desert Pack',
      photos: [0, 1, 2, 3, 4, 5],
      photosToMake: 1,
    });
    expect(catalogItem('PHO-002')).toMatchObject({
      name: 'Racing Pack',
      photos: [6, 7, 8, 9, 10, 11],
      photosToMake: 0,
    });
    expect(catalogItem('PHO-003')).toMatchObject({
      name: 'Royal Pack',
      photos: [12, 13, 14, 15],
      photosToMake: 2,
    });
    expect(photoPackOf(0)?.code).toBe('PHO-001');
    expect(photoPackOf(11)?.code).toBe('PHO-002');
    expect(photoPackOf(15)?.code).toBe('PHO-003');
    expect(photoPackOf(16)).toBeUndefined();
    // No other item lists photos.
    expect(CATALOG.items.filter((i) => i.photos).map((i) => i.code)).toEqual([
      'PHO-001',
      'PHO-002',
      'PHO-003',
    ]);
  });

  it('BF70: a pack with photos still to make is off sale (Royal Pack; Desert Pack until its new first photo), the Racing Pack sells', () => {
    const royal = catalogItem('PHO-003')!;
    // a stored store config that names it stays valid …
    expect(isSellable(royal)).toBe(true);
    // … but the store does not offer it
    expect(isComplete(royal)).toBe(false);
    expect(storeItem('PHO-003')).toBeUndefined();
    expect(isSellable(catalogItem('PHO-001')!)).toBe(true);
    expect(storeItem('PHO-001')).toBeUndefined();
    expect(storeItem('PHO-002')?.priceRc).toBe(2000);
    expect(storeItem('PHO-002')?.priceRg).toBe(150);
    expect(
      CATALOG.items.filter((i) => !isComplete(i)).map((i) => i.code),
    ).toEqual(['PHO-001', 'PHO-003']);
  });

  it('Starter Stickers S07–S12 carry the build art names (Ashish 2026-11-18)', () => {
    expect(
      ['STK-S07', 'STK-S08', 'STK-S09', 'STK-S10', 'STK-S11', 'STK-S12'].map(
        (c) => catalogItem(c)?.name,
      ),
    ).toEqual(['Stars', 'Surprise', 'Think', 'Angry', 'Sleep', 'Roar']);
  });

  it('the six band-floor prices from Ashish §22 #1', () => {
    for (const code of [
      'NFR-002',
      'PFR-003',
      'PHO-002',
      'PDC-002',
      'PDC-003',
    ]) {
      expect(catalogItem(code)).toMatchObject({
        rarity: 'rare',
        priceRc: 2000,
        priceRg: 150,
      });
    }
    expect(catalogItem('HRN-003')).toMatchObject({
      rarity: 'epic',
      priceRc: null,
      priceRg: 600,
    });
  });

  it('Drop 01: the 4 Desert Stallion cars with their GDD prices and kits', () => {
    const car = (code: string) => catalogItem(code)!;
    expect(car('CAR-001')).toMatchObject({
      modelCode: 'MDL-001',
      rarity: 'common',
      free: true,
      priceRc: null,
      kit: ['CAR-001-K1', 'CAR-001-K2'],
    });
    expect(car('CAR-002')).toMatchObject({
      rarity: 'common',
      priceRc: 2000,
      priceRg: null,
    });
    expect(car('CAR-003')).toMatchObject({
      name: 'Night Matte',
      rarity: 'epic',
      priceRc: null,
      priceRg: 3000,
    });
    expect(car('CAR-004')).toMatchObject({
      rarity: 'rare',
      priceRc: 10000,
      priceRg: 1000,
    });
    expect(car('CAR-004').kit).toHaveLength(3);
    expect(catalogItem('CAR-004-K2')).toMatchObject({
      type: AssetType.NEON_UNDERGLOW,
      carCode: 'CAR-004',
      kitSlot: 'underglow',
      neverSold: true,
    });
  });

  it('kit ladder: 2 / 3 / 4 / 6 / 7 items by car rarity; kit items never sold', () => {
    const size = { common: 2, rare: 3, epic: 4, legendary: 6, royal: 7 };
    for (const item of CATALOG.items.filter(
      (i) => i.type === AssetType.CAR_SKIN,
    )) {
      expect(item.kit).toHaveLength(size[item.rarity as keyof typeof size]);
    }
    for (const kit of CATALOG.items.filter((i) => i.source === 'kit')) {
      expect(isSellable(kit)).toBe(false);
    }
  });

  it('Starter Stickers STK-S01…S12: free, hidden, never sold; S01–S05 in slots 1–5', () => {
    const starters = CATALOG.items.filter((i) => /^STK-S\d{2}$/.test(i.code));
    expect(starters.map((i) => i.code)).toEqual(
      Array.from(
        { length: 12 },
        (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
      ),
    );
    for (const s of starters) {
      expect(s).toMatchObject({
        type: AssetType.STICKER,
        free: true,
        hidden: true,
        neverSold: true,
      });
      expect(isSellable(s)).toBe(false);
    }
    expect(starters.slice(0, 5).map((s) => s.equipSlot)).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });

  it('starter loadout codes: NFR-S01, TTL-S01, PHO-S01, PFR-S01 (BF35), CHR-001, CAR-001 and the 12 stickers', () => {
    expect([...STARTER_CATALOG_CODES].sort()).toEqual(
      [
        'CAR-001',
        'CHR-001',
        'NFR-S01',
        'PFR-S01',
        'PHO-S01',
        'TTL-S01',
        ...Array.from(
          { length: 12 },
          (_, i) => `STK-S${String(i + 1).padStart(2, '0')}`,
        ),
      ].sort(),
    );
  });

  it('Day 7 exclusives are never sold (MF4 guard list)', () => {
    expect([...DAILY_EXCLUSIVE_CODES].sort()).toEqual([
      'DEC-021',
      'DEC-033',
      'PDC-012',
      'PDC-019',
      'TRL-021',
      'TRL-037',
      'UGL-014',
      'UGL-022',
    ]);
    for (const code of DAILY_EXCLUSIVE_CODES) {
      expect(isSellable(catalogItem(code)!)).toBe(false);
    }
  });

  it('rank rewards and VIP items are never sold', () => {
    for (const code of [
      'NFR-013',
      'PDC-010',
      'DEC-041',
      'PFR-017',
      'TTL-013',
      'NFR-023',
      'TTL-050',
    ]) {
      expect(catalogItem(code)).toBeDefined();
      expect(isSellable(catalogItem(code)!)).toBe(false);
    }
    expect(catalogItem('DEC-041')).toMatchObject({
      type: AssetType.DECAL,
      rarity: 'rare',
      source: 'rank',
    });
  });

  it('Decals DEC-035…039 (former stamps) at the new prices; no EMO / STP / CMP items', () => {
    expect(catalogItem('DEC-035')).toMatchObject({
      rarity: 'common',
      priceRc: 600,
    });
    expect(catalogItem('DEC-039')).toMatchObject({
      rarity: 'royal',
      priceRg: 4500,
      limited: true,
    });
    expect(CATALOG.items.some((i) => /^(EMO|STP|CMP)-/.test(i.code))).toBe(
      false,
    );
    expect(
      CATALOG.items.some((i) =>
        ['emote', 'post_match_stamp', 'companion'].includes(String(i.type)),
      ),
    ).toBe(false);
  });

  it('nothing in the catalog is currency, XP or a booster: no item can credit RC', () => {
    expect(
      CATALOG.items.filter((i) =>
        [AssetType.CURRENCY, AssetType.XP, AssetType.COMBO].includes(
          i.type as AssetType,
        ),
      ),
    ).toEqual([]);
    // RC prices only on Common / Rare; RG only Rare and up (no RC from RG).
    for (const i of CATALOG.items.filter((x) => x.priceRc !== null)) {
      expect(['common', 'rare']).toContain(i.rarity);
    }
  });

  it('permanent ids map to fixed asset ids; legacy rows keep their ids', () => {
    expect(catalogItem('CAR-001')).toMatchObject({
      type: AssetType.CAR_SKIN,
      assetId: 0,
    });
    expect(catalogItem('MDL-001')).toMatchObject({
      type: AssetType.CAR_MODEL,
      assetId: 0,
    });
    expect(catalogItem('NFR-S01')!.assetId).toBe(10);
    expect(catalogItem('TTL-S01')!.assetId).toBe(46);
    expect(catalogItem('DEC-041')!.assetId).toBe(1041);
    expect(catalogItem('STK-S01')!.assetId).toBe(901);
    expect(catalogItem('CAR-004-K2')!.assetId).toBe(5042);
    expect(CATALOG_BY_CODE.size).toBe(CATALOG.items.length);
  });

  it('default plate 4235: shared, never sold, six GCC countries', () => {
    expect(DEFAULT_PLATE_ASSET_ID).toBe(4235);
    const row = virtualRowByRef(AssetType.NUMBER_PLATE_NUMBER, 4235)!;
    expect(row.metaData).toMatchObject({
      displayNumber: '4235',
      defaultPlate: true,
      neverSold: true,
    });
    expect(CATALOG.defaultPlate.countries).toEqual([
      'UAE',
      'KSA',
      'KWT',
      'QAT',
      'BHR',
      'OMN',
    ]);
  });

  it('a themed car row carries its model as parentAssetId', () => {
    const row = virtualRowByRef(AssetType.CAR_SKIN, 1003)!;
    expect(row.metaData).toMatchObject({
      itemCode: 'CAR-003',
      modelCode: 'MDL-001',
      parentAssetId: 0,
    });
  });
});
