import { AssetRarity, AssetType } from '../assetData/schemas/assetData.schema';
import {
  CATALOG,
  catalogItem,
  type CatalogItem,
} from '../catalog/catalog.data';
import { priceChecks } from '../catalog/catalog.rules';
import {
  CREATABLE_PREFIXES,
  editScope,
  effectiveLifecycle,
  kitAssetId,
  kitItemsFor,
  lifecycleMoveIssue,
  needsSignOff,
  newAssetId,
  nextItemCode,
  redropFor,
  relistIssue,
  tabOf,
} from './catalog-admin.rules';

/**
 * M26c · ADM-15 / 15b / 15c rules: Lobby Config #11 + #31, Store Catalog #11,
 * Categories › ID Prefixes + Rarity & Prices, Car Instance & Kit.
 */
const item = (over: Partial<CatalogItem>): CatalogItem => ({
  code: 'RIM-099',
  type: AssetType.RIM,
  assetId: 1099,
  name: 'X',
  rarity: AssetRarity.RARE,
  priceRc: 2500,
  priceRg: 250,
  free: false,
  limited: false,
  hidden: false,
  neverSold: false,
  earnedEdition: false,
  source: 'store',
  carCode: null,
  kitSlot: null,
  modelCode: null,
  release: null,
  placeholder: false,
  description: null,
  legacy: null,
  ...over,
});

const issues = (over: Partial<CatalogItem>) => priceChecks(item(over)).issues;

describe('M26c price bands (outside = refused)', () => {
  it.each([
    [
      'Common 300 RC (band floor)',
      { rarity: AssetRarity.COMMON, priceRc: 300, priceRg: null },
    ],
    [
      'Common 1,500 RC (band top)',
      { rarity: AssetRarity.COMMON, priceRc: 1500, priceRg: null },
    ],
    ['Rare 2,000 RC / 150 RG', { priceRc: 2000, priceRg: 150 }],
    ['Rare 2,200 RC / 220 RG (board ADM-15c)', { priceRc: 2200, priceRg: 220 }],
    [
      'Epic 3,000 RG',
      { rarity: AssetRarity.EPIC, priceRc: null, priceRg: 3000 },
    ],
    [
      'Legendary 1,500 RG',
      { rarity: AssetRarity.LEGENDARY, priceRc: null, priceRg: 1500 },
    ],
    [
      'Royal Limited 10,000 RG',
      {
        rarity: AssetRarity.ROYAL,
        priceRc: null,
        priceRg: 10000,
        limited: true,
      },
    ],
    [
      'Earned Edition 5,000 RC',
      { earnedEdition: true, priceRc: 5000, priceRg: null },
    ],
  ])('accepts %s', (_l, over) => {
    expect(issues(over)).toEqual([]);
  });

  it.each([
    [
      'Common 1,600 RC',
      { rarity: AssetRarity.COMMON, priceRc: 1600, priceRg: null },
      'outside the common band',
    ],
    [
      'Common 299 RC',
      { rarity: AssetRarity.COMMON, priceRc: 299, priceRg: null },
      'outside the common band',
    ],
    [
      'Common with an RG price',
      { rarity: AssetRarity.COMMON, priceRc: 500, priceRg: 100 },
      'RG buys Rare and up',
    ],
    [
      'Rare 1,100 RG',
      { priceRc: 2500, priceRg: 1100 },
      'outside the rare band',
    ],
    ['Rare 1,999 RC', { priceRc: 1999, priceRg: 250 }, 'outside the rare band'],
    ['Rare with one price', { priceRc: 2500, priceRg: null }, 'both prices'],
    [
      'Epic with an RC price',
      { rarity: AssetRarity.EPIC, priceRc: 3000, priceRg: 900 },
      'RC buys Common and Rare',
    ],
    [
      'Epic 599 RG',
      { rarity: AssetRarity.EPIC, priceRc: null, priceRg: 599 },
      'outside the epic band',
    ],
    [
      'Legendary 6,001 RG',
      { rarity: AssetRarity.LEGENDARY, priceRc: null, priceRg: 6001 },
      'outside the legendary band',
    ],
    [
      'Royal not Limited',
      { rarity: AssetRarity.ROYAL, priceRc: null, priceRg: 5000 },
      'Limited',
    ],
    [
      'Uncommon priced',
      { rarity: AssetRarity.UNCOMMON, priceRc: 500, priceRg: null },
      'reward-only',
    ],
    [
      'a store item with no price',
      { priceRc: null, priceRg: null },
      'needs a price',
    ],
    ['a fraction', { priceRc: 2500.5, priceRg: 250 }, 'whole number'],
    [
      'Earned Edition 4,999 RC',
      { earnedEdition: true, priceRc: 4999, priceRg: null },
      '5,000–10,000',
    ],
    [
      'Earned Edition with RG',
      { earnedEdition: true, priceRc: 6000, priceRg: 300 },
      'RC only',
    ],
    [
      'a never-sold item with a price',
      { neverSold: true, source: 'bp', priceRc: 500, priceRg: null },
      'never sold',
    ],
  ])('refuses %s', (_l, over, msg) => {
    expect(issues(over).join(' | ')).toContain(msg);
  });

  it('cars cost exactly their rarity car price (Categories › car price)', () => {
    const car = { type: AssetType.CAR_SKIN, code: 'CAR-099' };
    expect(
      issues({
        ...car,
        rarity: AssetRarity.EPIC,
        priceRc: null,
        priceRg: 3000,
      }),
    ).toEqual([]);
    expect(
      issues({
        ...car,
        rarity: AssetRarity.COMMON,
        priceRc: 2000,
        priceRg: null,
      }),
    ).toEqual([]);
    expect(
      issues({
        ...car,
        rarity: AssetRarity.EPIC,
        priceRc: null,
        priceRg: 2900,
      })[0],
    ).toContain('a epic car costs 3000 RG');
  });

  it('Rim = ¼ of the car price and the sticker ladder only warn', () => {
    const rim = priceChecks(item({ priceRc: 2200, priceRg: 220 }));
    expect(rim.issues).toEqual([]);
    expect(rim.warnings.join()).toContain('¼');
    const sticker = priceChecks(
      item({
        code: 'STK-099',
        type: AssetType.STICKER,
        priceRc: 2500,
        priceRg: 200,
      }),
    );
    expect(sticker.issues).toEqual([]);
    expect(sticker.warnings.join()).toContain('floor');
  });
});

describe('M26c item ids (permanent, never reused, Categories prefixes)', () => {
  it('the next id is one above the highest regular number of the prefix', () => {
    // RIM-001…011 + RIM-M01 (reserved member series): the board's sample "RIM-012"
    expect(nextItemCode('RIM', CATALOG.items)).toBe('RIM-012');
    expect(nextItemCode('CAR', CATALOG.items)).toBe('CAR-034');
  });

  it('Draft and Archived items keep their ids (never reused); -S## / -M## / -K# are not counted', () => {
    const list = [
      { code: 'RIM-001' },
      { code: 'RIM-007' }, // archived or draft: still taken
      { code: 'RIM-S01' },
      { code: 'RIM-M01' },
      { code: 'RIM-020-K1' },
      { code: 'UGL-050' },
    ];
    expect(nextItemCode('RIM', list)).toBe('RIM-008');
    expect(nextItemCode('TRL', list)).toBe('TRL-001');
    expect(nextItemCode('RIM', [{ code: 'RIM-999' }])).toBeNull();
  });

  it('asset ids are fixed by the id (M15: 1000 + n; kit 5000 + car × 10 + k)', () => {
    expect(newAssetId('RIM-013')).toBe(1013);
    expect(kitAssetId('CAR-034', 2)).toBe(5342);
    expect(kitAssetId('CAR-004', 1)).toBe(catalogItem('CAR-004-K1')!.assetId);
  });

  it('only real item prefixes can be added (no photo packs, models, Rename Cards or retired categories)', () => {
    expect(CREATABLE_PREFIXES.sort()).toEqual(
      [
        'CAR',
        'CHR',
        'DEC',
        'ENG',
        'EXH',
        'HRN',
        'NFR',
        'PDC',
        'PFR',
        'RIM',
        'STK',
        'TRL',
        'TTL',
        'UGL',
      ].sort(),
    );
    for (const retired of ['EMO', 'STP', 'CMP', 'PHO', 'MDL', 'RNC', 'PLT']) {
      expect(CREATABLE_PREFIXES).not.toContain(retired);
    }
  });

  it('a new car gets its kit from the rarity ladder, like the seed cars', () => {
    const car = item({
      code: 'CAR-034',
      type: AssetType.CAR_SKIN,
      name: 'Night Rider',
      rarity: AssetRarity.ROYAL,
      priceRc: null,
      priceRg: 10000,
      limited: true,
    });
    const kit = kitItemsFor(car, CATALOG.kitLadder);
    expect(kit.map((k) => [k.code, k.type, k.assetId, k.name])).toEqual([
      ['CAR-034-K1', 'rim', 5341, 'Night Rider Rims'],
      ['CAR-034-K2', 'neon_underglow', 5342, 'Night Rider Neon Underglow'],
      ['CAR-034-K3', 'exhaust_fx', 5343, 'Night Rider Exhaust FX'],
      ['CAR-034-K4', 'engine_sound', 5344, 'Night Rider Engine Sound'],
      ['CAR-034-K5', 'horn_sound', 5345, 'Night Rider Horn'],
      ['CAR-034-K6', 'decal', 5346, 'Night Rider Decal'],
      ['CAR-034-K7', 'drift_trail', 5347, 'Night Rider Drift Trail'],
    ]);
    for (const k of kit) {
      expect(k).toMatchObject({
        neverSold: true,
        source: 'kit',
        carCode: 'CAR-034',
        rarity: 'royal',
      });
    }
    // same shape as a seed royal car's kit
    const seedKit = catalogItem('CAR-026')!.kit!.map((c) => catalogItem(c)!);
    expect(seedKit.map((k) => k.name.replace('Sultan Cruiser ', ''))).toEqual(
      kit.map((k) => k.name.replace('Night Rider ', '')),
    );
  });
});

describe('M26c lifecycle (Draft · Scheduled · Live · Archived, never deleted)', () => {
  it.each([
    ['draft', 'scheduled', true],
    ['draft', 'live', true],
    ['scheduled', 'draft', true],
    ['scheduled', 'live', true],
    ['live', 'archived', true],
    ['archived', 'live', true],
    ['live', 'draft', false],
    ['live', 'scheduled', false],
    ['archived', 'draft', false],
  ] as const)('%s → %s allowed: %s', (from, to, ok) => {
    expect(lifecycleMoveIssue(from, to) === null).toBe(ok);
  });

  it('a seed store item is Scheduled until its release, then Live; never-sold items are Live', () => {
    const now = new Date('2027-03-01T00:00:00Z');
    const dec = catalogItem('DEC-006')!;
    expect(effectiveLifecycle(dec, new Date('2027-01-01T00:00:00Z'), now)).toBe(
      'live',
    );
    expect(effectiveLifecycle(dec, new Date('2027-04-01T00:00:00Z'), now)).toBe(
      'scheduled',
    );
    expect(effectiveLifecycle(dec, null, now)).toBe('scheduled');
    expect(effectiveLifecycle(catalogItem('STK-001')!, null, now)).toBe('live');
    expect(
      effectiveLifecycle({ ...dec, lifecycle: 'archived' }, new Date(0), now),
    ).toBe('archived');
  });
});

describe('BF33 · Archived → Live only through a Re-Drop (Store Design #13, Ashish §56 #3)', () => {
  // RD-2027-03: the 3rd Thursday of March 2027, 8 PM GST.
  const RD = {
    id: 'RD-2027-03',
    name: 'March Re-Drop',
    at: '2027-03-18T16:00:00.000Z',
    items: ['DEC-006', 'RIM-003', 'UGL-005'],
  };
  const t = (iso: string) => new Date(iso);

  it('direct relist refused: an Archived item in no Re-Drop', () => {
    const issue = relistIssue(
      'DEC-006',
      'archived',
      'live',
      [],
      t('2027-03-19T00:00:00Z'),
    );
    expect(issue).toMatch(/only through a Re-Drop \(Store Design #13\)/);
    expect(issue).toMatch(/store\.redrops/);
    // Another Re-Drop that does not list it does not help.
    expect(
      relistIssue(
        'DEC-007',
        'archived',
        'live',
        [RD],
        t('2027-03-19T00:00:00Z'),
      ),
    ).not.toBeNull();
  });

  it('refused before its Re-Drop opens (never a silent return) and after its week', () => {
    const before = relistIssue(
      'DEC-006',
      'archived',
      'live',
      [RD],
      t('2027-03-18T15:59:59Z'),
    );
    expect(before).toMatch(/RD-2027-03 .* opens 2027-03-18T16:00:00.000Z/);
    expect(
      relistIssue(
        'DEC-006',
        'archived',
        'live',
        [RD],
        t('2027-03-25T16:00:00Z'),
      ),
    ).not.toBeNull();
  });

  it('Re-Drop relist allowed: while a Re-Drop that lists the item is open', () => {
    for (const now of [
      '2027-03-18T16:00:00Z',
      '2027-03-21T12:00:00Z',
      '2027-03-25T15:59:59Z',
    ]) {
      expect(
        relistIssue('DEC-006', 'archived', 'live', [RD], t(now)),
      ).toBeNull();
    }
    expect(redropFor('DEC-006', [RD], t('2027-03-20T00:00:00Z'))).toEqual({
      id: 'RD-2027-03',
      name: 'March Re-Drop',
      at: '2027-03-18T16:00:00.000Z',
      open: true,
    });
    expect(redropFor('DEC-006', [RD], t('2027-03-01T00:00:00Z'))?.open).toBe(
      false,
    );
    expect(redropFor('DEC-006', [RD], t('2027-04-01T00:00:00Z'))).toBeNull();
  });

  it('only the Archived → Live move is checked', () => {
    const now = t('2027-03-01T00:00:00Z');
    expect(relistIssue('DEC-006', 'live', 'archived', [], now)).toBeNull();
    expect(relistIssue('DEC-006', 'draft', 'live', [], now)).toBeNull();
    expect(relistIssue('DEC-006', 'scheduled', 'live', [], now)).toBeNull();
    expect(relistIssue('DEC-006', 'archived', 'archived', [], now)).toBeNull();
  });
});

describe('M26c sign-off (Lobby Config #11 / #31, ADM-15c)', () => {
  const p = (rc: number | null, rg: number | null, rarity = 'rare') => ({
    priceRc: rc,
    priceRg: rg,
    rarity,
  });

  it('a price or rarity change on a Live item needs sign-off', () => {
    expect(needsSignOff('live', p(2500, 250), p(2200, 220))).toBe(true);
    expect(needsSignOff('live', p(2500, 250), p(2500, 250, 'epic'))).toBe(true);
  });

  it('no change, or an item that is not Live yet, needs none', () => {
    expect(needsSignOff('live', p(2500, 250), p(2500, 250))).toBe(false);
    for (const life of ['draft', 'scheduled', 'archived'] as const) {
      expect(needsSignOff(life, p(2500, 250), p(2200, 220))).toBe(false);
    }
  });
});

describe('M26c what ADM-15b may edit', () => {
  it.each([
    ['CHR-001', 'none'], // starter (board: read only here)
    ['CAR-001', 'none'], // free starter car
    ['NFR-S01', 'none'],
    ['STK-S01', 'none'],
    ['CAR-004-K1', 'none'], // kit item ships with its car
    ['RNC-001', 'none'], // Rename Card packs
    ['STK-001', 'text'], // Battle Pass reward
    ['CAR-M01', 'text'], // VIP member car
    ['MDL-001', 'text'], // car model (reference)
    ['DEC-006', 'all'],
    ['CAR-004', 'all'],
  ])('%s → %s', (code, scope) => {
    expect(editScope(catalogItem(code)!)).toBe(scope);
  });

  it('tabs follow the board (Cars, Identity, Car accessories, Stickers, Utility)', () => {
    expect(
      ['CAR-004', 'CHR-002', 'RIM-003', 'STK-001', 'RNC-001'].map((c) =>
        tabOf({ code: c }),
      ),
    ).toEqual(['Cars', 'Identity', 'Car accessories', 'Stickers', 'Utility']);
  });
});
