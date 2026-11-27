import { AssetType } from '../assetData/schemas/assetData.schema';
import { STORE_DEFAULTS } from '../config/keys/store.schema';
import { priceVersions } from '../store/front/price-version';
import {
  isReleased,
  releaseIndex,
  STORE_ITEMS,
  storeItem,
} from '../store/front/store-items';
import { applyCatalogOverlay, seedItem } from './catalog-overlay';
import {
  CATALOG,
  CATALOG_BY_CODE,
  catalogItem,
  catalogItemByRef,
  SEED_ITEMS,
  type CatalogItem,
} from './catalog.data';
import { isSellable, priceChecks } from './catalog.rules';
import { CatalogService } from './catalog.service';

/**
 * M26c · live item catalog (Store Catalog #11, Lobby Config #31, Server &
 * Backend #11): the GDD seed plus the ADM-15 rows, rebuilt in place so every
 * synchronous reader (store, inventory, grants) sees the change.
 */
const newRim = (over: Partial<CatalogItem> = {}): CatalogItem => ({
  code: 'RIM-099',
  type: AssetType.RIM,
  assetId: 1099,
  name: 'Test Spoke',
  rarity: 'rare' as CatalogItem['rarity'],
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
  placeholder: true,
  description: null,
  legacy: null,
  ...over,
});

describe('M26c live catalog overlay', () => {
  afterEach(() => applyCatalogOverlay([]));

  it('every GDD seed item sold in the store passes the ADM-15 price checks (bands)', () => {
    const sold = SEED_ITEMS.filter((i) => isSellable(i as CatalogItem));
    expect(sold.length).toBeGreaterThan(80);
    const bad = sold
      .map((i) => ({
        code: i.code,
        issues: priceChecks(i as CatalogItem).issues,
      }))
      .filter((r) => r.issues.length);
    expect(bad).toEqual([]);
  });

  it('a seed price change lands in place: same object, store item, new price version (STO-11b)', () => {
    const before = catalogItem('RIM-003')!;
    const versionBefore = priceVersions(storeItem('RIM-003')!, null);
    applyCatalogOverlay([
      {
        code: 'RIM-003',
        created: false,
        fields: { priceRc: 2200, priceRg: 220 },
        lifecycle: null,
        releaseAt: null,
      },
    ]);
    const after = catalogItem('RIM-003')!;
    expect(after).toBe(before);
    expect([after.priceRc, after.priceRg]).toEqual([2200, 220]);
    expect(storeItem('RIM-003')!.priceRg).toBe(220);
    expect(CATALOG.items.find((i) => i.code === 'RIM-003')!.priceRc).toBe(2200);
    const versionAfter = priceVersions(storeItem('RIM-003')!, null);
    expect(versionAfter.priceVersionRc).not.toBe(versionBefore.priceVersionRc);
    expect(versionAfter.priceVersionRg).not.toBe(versionBefore.priceVersionRg);
    // the GDD seed itself never changes
    expect(seedItem('RIM-003')!.priceRc).toBe(2500);
    applyCatalogOverlay([]);
    expect(catalogItem('RIM-003')!.priceRc).toBe(2500);
  });

  it('only editable fields apply to a seed item (id, type, asset id never change)', () => {
    applyCatalogOverlay([
      {
        code: 'DEC-006',
        created: false,
        fields: {
          name: 'Islamic Star',
          code: 'DEC-999',
          assetId: 77,
          type: AssetType.RIM,
          source: 'bp',
        } as Partial<CatalogItem>,
        lifecycle: null,
        releaseAt: null,
      },
    ]);
    const item = catalogItem('DEC-006')!;
    expect(item).toMatchObject({
      code: 'DEC-006',
      name: 'Islamic Star',
      assetId: 5,
      type: AssetType.DECAL,
      source: 'store',
    });
    expect(catalogItem('DEC-999')).toBeUndefined();
  });

  it('a new item is in every map; Draft is never sold nor served to clients', () => {
    const svc = new CatalogService();
    applyCatalogOverlay([
      {
        code: 'RIM-099',
        created: true,
        fields: newRim(),
        lifecycle: 'draft',
        releaseAt: null,
      },
    ]);
    expect(CATALOG_BY_CODE.get('RIM-099')?.name).toBe('Test Spoke');
    expect(catalogItemByRef(AssetType.RIM, 1099)?.code).toBe('RIM-099');
    expect(isSellable(catalogItem('RIM-099')!)).toBe(false);
    expect(STORE_ITEMS.some((i) => i.code === 'RIM-099')).toBe(false);
    expect(
      svc
        .list({ includeHidden: true })
        .data.some((i) => i.itemCode === 'RIM-099'),
    ).toBe(false);
    expect(() => svc.findByCode('RIM-099')).toThrow();
  });

  it('Live with a past date sells; Scheduled waits for its date or a drop', () => {
    const now = new Date('2027-03-01T12:00:00Z');
    const rows = (lifecycle: 'live' | 'scheduled', at: string | null) => [
      {
        code: 'RIM-099',
        created: true,
        fields: newRim(),
        lifecycle,
        releaseAt: at,
      },
    ];
    applyCatalogOverlay(rows('live', '2027-02-01T00:00:00Z'));
    let rel = releaseIndex(STORE_DEFAULTS.drops);
    expect(storeItem('RIM-099')).toBeDefined();
    expect(isReleased(rel, 'RIM-099', now)).toBe(true);

    applyCatalogOverlay(rows('scheduled', '2027-04-01T00:00:00Z'));
    rel = releaseIndex(STORE_DEFAULTS.drops);
    expect(isReleased(rel, 'RIM-099', now)).toBe(false);
    expect(isReleased(rel, 'RIM-099', new Date('2027-04-02T00:00:00Z'))).toBe(
      true,
    );

    // no date: only a drop that lists it releases it (not the launch default)
    applyCatalogOverlay(rows('scheduled', null));
    rel = releaseIndex(STORE_DEFAULTS.drops);
    expect(isReleased(rel, 'RIM-099', now)).toBe(false);
  });

  it('Archived leaves the store but stays in the catalog: owned items still resolve (never taken back)', () => {
    const svc = new CatalogService();
    applyCatalogOverlay([
      {
        code: 'DEC-006',
        created: false,
        fields: {},
        lifecycle: 'archived',
        releaseAt: null,
      },
    ]);
    expect(storeItem('DEC-006')).toBeUndefined();
    expect(catalogItem('DEC-006')).toBeDefined();
    expect(catalogItemByRef(AssetType.DECAL, 5)?.code).toBe('DEC-006');
    expect(svc.findByCode('DEC-006').data).toMatchObject({
      itemCode: 'DEC-006',
      lifecycle: 'archived',
      sellable: false,
    });
  });

  it('applying twice is stable and the item count is seed + new items', () => {
    const rows = [
      {
        code: 'RIM-099',
        created: true,
        fields: newRim(),
        lifecycle: 'live' as const,
        releaseAt: null,
      },
    ];
    applyCatalogOverlay(rows);
    applyCatalogOverlay(rows);
    expect(CATALOG.items.length).toBe(SEED_ITEMS.length + 1);
    expect(CATALOG.items.filter((i) => i.code === 'RIM-099')).toHaveLength(1);
    applyCatalogOverlay([]);
    expect(CATALOG.items.length).toBe(SEED_ITEMS.length);
    expect(catalogItem('RIM-099')).toBeUndefined();
  });
});

/**
 * M26c seed check (GDD 2026-11-26): Drop 01 = Desert Stallion MDL-001 with
 * CAR-001…004 (Store Design #21); member car CAR-M01 + kit K1…K6 never sold
 * (Subscriptions #21). CAR-M02 + kit come with Kanak's `bf19bMemberCarM02`
 * (not on this branch yet: checked when present).
 */
describe('M26c seed matches the GDD', () => {
  it('Drop 01 is the launch line-up: CAR-001…004 on MDL-001, with their rarities', () => {
    const drop01 = STORE_DEFAULTS.drops[0];
    const want = {
      'CAR-001': 'common',
      'CAR-002': 'common',
      'CAR-003': 'epic',
      'CAR-004': 'rare',
    };
    for (const [code, rarity] of Object.entries(want)) {
      expect(catalogItem(code)).toMatchObject({ modelCode: 'MDL-001', rarity });
    }
    expect(catalogItem('MDL-001')?.name).toMatch(/Desert Stallion/);
    expect(catalogItem('CAR-001')).toMatchObject({
      free: true,
      source: 'starter',
    });
    // the sold launch cars are in the first drop
    expect(drop01.cars).toEqual(
      expect.arrayContaining(['CAR-002', 'CAR-003', 'CAR-004']),
    );
    expect(drop01.cars).not.toContain('CAR-005');
  });

  it.each(['CAR-M01', 'CAR-M02'])(
    '%s + its 6-item kit are never sold (VIP only)',
    (car) => {
      const item = catalogItem(car);
      if (!item) {
        // CAR-M02 lands with Kanak's bf19bMemberCarM02 (Update-Back-as-per-GDD).
        expect(car).toBe('CAR-M02');
        return;
      }
      expect(item).toMatchObject({
        neverSold: true,
        hidden: true,
        source: 'vip',
        rarity: 'legendary',
        priceRc: null,
        priceRg: null,
      });
      expect(item.kit).toHaveLength(6);
      for (const k of item.kit!) {
        expect(catalogItem(k)).toMatchObject({ neverSold: true, carCode: car });
      }
      expect(isSellable(item)).toBe(false);
    },
  );
});
