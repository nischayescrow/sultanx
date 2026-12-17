import { catalogItem, type CatalogItem } from '../../catalog/catalog.data';
import { STORE_DEFAULTS, storeSchema } from '../../config/keys/store.schema';
import {
  DAY_MS,
  SOFT_LAUNCH_AT,
  currentDrop,
  defaultDrops,
  dropEndsAt,
  gstWeekdayHour,
  nextDrop,
  parseReleaseDay,
  weekStartGst,
} from './store-calendar';
import {
  NEVER_DISCOUNTED_SKU,
  dealBlock,
  pickDailyDeal,
  priceOf,
  salePrice,
} from './discount';
import {
  STORE_ITEMS,
  limitedResting,
  releaseIndex,
  saleBlock,
  storeItem,
} from './store-items';
import { keepSold } from './store-context.service';
import { AssetType } from '../../assetData/schemas/assetData.schema';
import {
  EMPTY_STAT,
  boughtByType,
  featuredSlots,
  forYou,
  pedestals,
  personalPedestals,
  playerSouk,
  restCandidates,
  soukShared,
  spotlightOrder,
  type ItemStat,
} from './surfacing';
import { ownedCodes } from './store-views';
import { devSalePct } from './store-clock';

const item = (code: string) => catalogItem(code)!;
const S = STORE_DEFAULTS.surfacing;
const drops = defaultDrops();
const rel = releaseIndex(drops);
const LAUNCH = new Date('2027-01-07T16:00:00.000Z');
const at = (days: number) => new Date(LAUNCH.getTime() + days * DAY_MS);
const noStat = () => EMPTY_STAT;

describe('M17 store calendar (Store Design #5–8, #21)', () => {
  it('parses catalog release text', () => {
    expect(parseReleaseDay('Drop 01 · 01 Jan 2027 (soft launch)')).toBe(
      '2027-01-01',
    );
    expect(parseReleaseDay('07 Jan 2027')).toBe('2027-01-07');
    expect(parseReleaseDay('04 Mar 2027 (City Ghost debut)')).toBe(
      '2027-03-04',
    );
    expect(parseReleaseDay(null)).toBeNull();
  });

  it('builds the Year-1 calendar: Thursday 8 PM GST, Drop 01 = launch line-up', () => {
    // BF28 · Store Design #21: Drop 01 goes live at soft launch (1 Jan 2027).
    expect(drops[0]).toMatchObject({
      id: 'DROP-01',
      name: 'Desert Stallion',
      at: SOFT_LAUNCH_AT,
    });
    // Launch line-up: the 3 sellable Desert Stallion themes; CAR-001 is the free starter.
    expect([...drops[0].cars].sort()).toEqual([
      'CAR-002',
      'CAR-003',
      'CAR-004',
    ]);
    expect(drops[1]).toMatchObject({
      id: 'DROP-02',
      name: 'Stallion Gold',
      cars: ['CAR-005'],
    });
    for (const d of drops.slice(1)) {
      expect(gstWeekdayHour(new Date(d.at))).toEqual({ weekday: 4, hour: 20 });
    }
    // BF33 · Year-1 Drop Calendar W2 / CAR-005 Release 07 Jan 2027.
    expect(drops[1].at).toBe('2027-01-07T16:00:00.000Z');
    // City Ghost debut week: Ghost Legend leads, Urban Camo joins the catalog.
    const ghost = drops.find((d) => d.cars.includes('CAR-010'))!;
    expect(ghost.cars).toEqual(['CAR-010', 'CAR-008']);
    // No member / BP / starter car is in a drop.
    expect(drops.flatMap((d) => d.cars)).not.toEqual(
      expect.arrayContaining(['CAR-001', 'CAR-030', 'CAR-031', 'CAR-032']),
    );
  });

  it('opens a 7-day window and teases the next drop', () => {
    expect(currentDrop(drops, at(-6))?.drop.id).toBe('DROP-01');
    expect(currentDrop(drops, at(-0.01))?.drop.id).toBe('DROP-01');
    expect(currentDrop(drops, at(0))?.drop.id).toBe('DROP-02');
    expect(currentDrop(drops, at(6.9))?.drop.id).toBe('DROP-02');
    expect(currentDrop(drops, at(6.9))?.endsAt.toISOString()).toBe(
      at(7).toISOString(),
    );
    expect(nextDrop(drops, at(-1))?.id).toBe('DROP-02');
    expect(nextDrop(drops, at(1))?.id).toBe(drops[2].id);
  });

  describe('BF28 · Store Design #21: Drop 01 live at soft launch (Fri 1 Jan 2027)', () => {
    const LAUNCH_AT = new Date(SOFT_LAUNCH_AT);

    it('soft launch = 1 Jan 2027 00:00 Riyadh, a Friday', () => {
      expect(LAUNCH_AT.toISOString()).toBe('2026-12-31T21:00:00.000Z');
      expect(gstWeekdayHour(LAUNCH_AT)).toEqual({ weekday: 5, hour: 1 });
    });

    it('nothing before soft launch; Drop 01 (CAR-002 / 003 / 004) from the first second', () => {
      expect(currentDrop(drops, new Date(LAUNCH_AT.getTime() - 1))).toBeNull();
      const d = currentDrop(drops, LAUNCH_AT)!;
      expect(d.drop.id).toBe('DROP-01');
      expect(d.opensAt.toISOString()).toBe(SOFT_LAUNCH_AT);
      expect(
        saleBlock('CAR-002', rel, LAUNCH_AT, new Set(), new Set()),
      ).toBeNull();
      expect(
        saleBlock(
          'CAR-002',
          rel,
          new Date(LAUNCH_AT.getTime() - 1),
          new Set(),
          new Set(),
        ),
      ).toBe('NOT_RELEASED');
    });

    it('BF33: Drop 01 (Fri 1 Jan) ends when Drop 02 Stallion Gold opens, Thu 7 Jan 8 PM GST', () => {
      const d = currentDrop(drops, new Date('2027-01-05T12:00:00.000Z'))!;
      expect(d.drop.id).toBe('DROP-01');
      expect(d.endsAt.toISOString()).toBe('2027-01-07T16:00:00.000Z');
      const thu = new Date('2027-01-07T16:00:00.000Z');
      expect(currentDrop(drops, new Date(thu.getTime() - 1))?.drop.id).toBe(
        'DROP-01',
      );
      const d2 = currentDrop(drops, thu)!;
      expect(d2.drop).toMatchObject({ id: 'DROP-02', cars: ['CAR-005'] });
      expect(d2.opensAt.toISOString()).toBe('2027-01-07T16:00:00.000Z');
      expect(d2.endsAt.toISOString()).toBe('2027-01-14T16:00:00.000Z');
      // CAR-005 (Legendary, 6,000 RG) is on sale from 7 Jan 8 PM GST.
      expect(item('CAR-005')).toMatchObject({
        rarity: 'legendary',
        priceRg: 6000,
      });
      const none = new Set<string>();
      expect(
        saleBlock('CAR-005', rel, new Date(thu.getTime() - 1), none, none),
      ).toBe('NOT_RELEASED');
      expect(saleBlock('CAR-005', rel, thu, none, none)).toBeNull();
      // With no next drop planned, the launch drop would run to the slot
      // after its 7 days (safety net, never skip a week).
      expect(dropEndsAt(LAUNCH_AT).toISOString()).toBe(
        '2027-01-14T16:00:00.000Z',
      );
      expect(
        currentDrop(
          [drops[0]],
          new Date('2027-01-08T12:00:00.000Z'),
        )?.endsAt.toISOString(),
      ).toBe('2027-01-14T16:00:00.000Z');
      // A drop on the weekly slot still runs exactly 7 days.
      expect(
        dropEndsAt(new Date('2027-01-14T16:00:00.000Z')).toISOString(),
      ).toBe('2027-01-21T16:00:00.000Z');
    });

    it('weekly Thursday drops start 7 Jan: the first Thursday 8 PM GST week opens then', () => {
      expect(
        weekStartGst(new Date('2027-01-07T16:00:00.000Z'), 4, 20).toISOString(),
      ).toBe('2027-01-07T16:00:00.000Z');
      expect(gstWeekdayHour(new Date('2027-01-07T16:00:00.000Z'))).toEqual({
        weekday: 4,
        hour: 20,
      });
    });

    it('the config may open the launch drop off the weekly slot; any other drop must be on it', () => {
      const parse = (list: object[]) =>
        storeSchema.safeParse({ ...STORE_DEFAULTS, drops: list }).success;
      expect(parse(STORE_DEFAULTS.drops)).toBe(true);
      expect(STORE_DEFAULTS.drops[0].at).toBe(SOFT_LAUNCH_AT);
      // Drop 02 on a Friday is refused.
      expect(
        parse([drops[0], { ...drops[1], at: '2027-01-15T16:00:00.000Z' }]),
      ).toBe(false);
      // BF33: Drop 02 on Thu 7 Jan 8 PM GST (the default) is accepted.
      expect(parse([drops[0], drops[1]])).toBe(true);
    });
  });

  it('week start is the latest Thursday 8 PM GST', () => {
    expect(weekStartGst(at(3), 4, 20).toISOString()).toBe(LAUNCH.toISOString());
    expect(weekStartGst(at(0), 4, 20).toISOString()).toBe(LAUNCH.toISOString());
    expect(weekStartGst(new Date(LAUNCH.getTime() - 1), 4, 20).getTime()).toBe(
      LAUNCH.getTime() - 7 * DAY_MS,
    );
  });
});

describe('M17 what the store sells (Store Catalog #2, #9; MF4 Day 7)', () => {
  it('never lists kit, Battle Pass, Day 7, rank, starter or VIP items', () => {
    const sources = new Set(STORE_ITEMS.map((i) => i.source));
    expect([...sources]).toEqual(['store']);
    for (const code of [
      'CAR-001',
      'CAR-004-K1',
      'CAR-030',
      'NFR-023',
      'STK-S01',
    ]) {
      expect(storeItem(code)).toBeUndefined();
    }
  });

  it('refuses Day 7 exclusives, unreleased cars, resting and ended Limited items', () => {
    const none = new Set<string>();
    const day7 = STORE_ITEMS.find((i) => i.source === 'daily_exclusive');
    expect(day7).toBeUndefined();
    expect(saleBlock('CAR-005', rel, at(-1), none, none)).toBe('NOT_RELEASED');
    expect(saleBlock('CAR-005', rel, at(1), none, none)).toBeNull();
    expect(saleBlock('CAR-004', rel, at(1), new Set(['CAR-004']), none)).toBe(
      'RESTING',
    );
    // Royal Limited accessories sell in the launch week only (7 days from
    // soft launch, 1 Jan 2027; Ashish §30 #6, Store Design #21).
    expect(saleBlock('EXH-006', rel, at(-1), none, none)).toBeNull();
    expect(saleBlock('EXH-006', rel, at(1), none, none)).toBe('LIMITED_ENDED');
    expect(saleBlock('EXH-006', rel, at(8), none, none)).toBe('LIMITED_ENDED');
    expect(
      saleBlock('EXH-006', rel, at(8), none, new Set(['EXH-006'])),
    ).toBeNull();
    expect(limitedResting(rel, at(8), none).map((r) => r.code)).toContain(
      'EXH-006',
    );
    // After a Re-Drop week the 60-day rest starts again from that week's end.
    const back = new Map([['EXH-006', at(100)]]);
    const again = limitedResting(rel, at(120), none, back).find(
      (r) => r.code === 'EXH-006',
    );
    expect(again?.restedAt.getTime()).toBe(at(107).getTime());
    expect(saleBlock('DAY-999', rel, at(8), none, none)).toBe('NOT_FOR_SALE');
  });
});

describe('BF9: id-0 per-car items are sold again (asset id 0 is a real item)', () => {
  const ID0 = ['ENG-001', 'EXH-001', 'HRN-001', 'TRL-001', 'UGL-001'];

  it('the five id-0 accessories are store items on sale from the launch drop', () => {
    const none = new Set<string>();
    for (const code of ID0) {
      expect(item(code).assetId).toBe(0);
      expect(storeItem(code)?.code).toBe(code);
      expect(STORE_ITEMS.some((i) => i.code === code)).toBe(true);
      expect(saleBlock(code, rel, at(8), none, none)).toBeNull();
    }
  });

  it('a code the store does not sell answers NOT_FOR_SALE', () => {
    const none = new Set<string>();
    expect(saleBlock('CAR-001-K1', rel, at(8), none, none)).toBe(
      'NOT_FOR_SALE',
    );
  });

  it('a saved shelf drops a code the store no longer sells and keeps its size from the backfill', () => {
    const sold = STORE_ITEMS.filter((i) => i.type !== AssetType.CAR_SKIN)
      .slice(0, 3)
      .map((i) => i.code);
    const row = keepSold(
      ['CAR-001-K1', sold[0]],
      ['DAY-999', sold[1], sold[2]],
    );
    expect(row.shared).toEqual([sold[0], sold[1]]);
    expect(row.backfill).toEqual([sold[2]]);
    expect(keepSold([], ['DAY-999']).shared).toEqual([]);
  });
});

describe('M17 Discount Engine (DSC-001 / DSC-005)', () => {
  it('rounds sale prices down to 10 RG', () => {
    expect(salePrice(6000, 25)).toBe(4500);
    expect(salePrice(1300, 25)).toBe(970);
    expect(salePrice(250, 30)).toBe(170);
  });

  it('never discounts RC, Royal, Limited or Earned Editions', () => {
    const rare = item('RIM-003');
    const deal = {
      id: 'd',
      instrument: 'daily_deal' as const,
      pct: 25,
      startsAt: at(0),
      endsAt: at(1),
    };
    expect(priceOf(rare, 'RC', deal)).toEqual({
      list: 2500,
      price: 2500,
      deal: null,
    });
    expect(priceOf(rare, 'RG', deal)?.price).toBe(180);
    expect(priceOf(item('RIM-007'), 'RG', deal)?.price).toBe(2500);
    const ctx = { daysSinceDrop: 100, inPool: true, lastDealEnd: null };
    expect(dealBlock(item('RIM-007'), 25, ctx, at(100))).toBe(
      'not discountable',
    );
    expect(dealBlock(item('RIM-001'), 25, ctx, at(100))).toBe(
      'not discountable',
    );
  });

  it('30 days past the drop, 40–50 % from 90 days, 60-day cooldown', () => {
    const i = item('RIM-005');
    const base = { daysSinceDrop: 29, inPool: true, lastDealEnd: null };
    expect(dealBlock(i, 25, base, at(29))).toMatch(/30 days/);
    expect(dealBlock(i, 25, { ...base, daysSinceDrop: 30 }, at(30))).toBeNull();
    expect(dealBlock(i, 40, { ...base, daysSinceDrop: 60 }, at(60))).toMatch(
      /90/,
    );
    expect(dealBlock(i, 50, { ...base, daysSinceDrop: 90 }, at(90))).toBeNull();
    expect(
      dealBlock(
        i,
        25,
        { ...base, daysSinceDrop: 90, lastDealEnd: at(40) },
        at(90),
      ),
    ).toMatch(/60 days/);
    expect(
      dealBlock(i, 25, { ...base, daysSinceDrop: 30, inPool: false }, at(30)),
    ).toMatch(/pool/);
    // Discount #4: Re-Drops return at full list price
    expect(
      dealBlock(
        i,
        25,
        { ...base, daysSinceDrop: 300, returned: true },
        at(300),
      ),
    ).toMatch(/full list price/);
  });

  it('Battle Pass Premium, Premium Plus, catch-up and rentals are never discounted', () => {
    for (const sku of [
      'bp:BP1:premium',
      'bp:BP1:premium_plus',
      'bp:BP1:catch_up:5',
      'rental:CAR-005:3',
      'rename:3',
    ]) {
      expect(NEVER_DISCOUNTED_SKU.test(sku)).toBe(true);
    }
    expect(NEVER_DISCOUNTED_SKU.test('item:RIM-005')).toBe(false);
  });

  it('Daily Deal: override first, a car at most once a week, catalog share cap', () => {
    const cands = [item('CAR-003'), item('RIM-005'), item('UGL-004')];
    const ctx = () => ({ daysSinceDrop: 40, inPool: true, lastDealEnd: null });
    const base = {
      day: '2027-02-20',
      dayStart: at(44),
      dayEnd: at(45),
      depthPct: 25,
      candidates: cands,
      ctx,
      carDealThisWeek: false,
      onSale: new Set<string>(),
      shareWithOneMore: 0.02,
      saleLive: false,
      override: null,
    };
    expect(pickDailyDeal(base)?.item.code).toBe('CAR-003');
    expect(pickDailyDeal({ ...base, carDealThisWeek: true })?.item.code).toBe(
      'RIM-005',
    );
    expect(
      pickDailyDeal({ ...base, override: { item: 'UGL-004', depth_pct: 30 } })
        ?.deal.pct,
    ).toBe(30);
    expect(
      pickDailyDeal({ ...base, onSale: new Set(['CAR-003', 'RIM-005']) })?.item
        .code,
    ).toBe('UGL-004');
    expect(pickDailyDeal({ ...base, shareWithOneMore: 0.11 })).toBeNull();
    expect(
      pickDailyDeal({ ...base, shareWithOneMore: 0.11, saleLive: true }),
    ).not.toBeNull();
  });
});

describe('M17 Surfacing Engine', () => {
  it('Featured strip size: ceil(pool ÷ 6), 4–8, hidden below 9 cars (#2, Scaling)', () => {
    expect(
      [8, 9, 24, 25, 30, 31, 37, 43, 48, 60].map((n) => featuredSlots(n, S)),
    ).toEqual([0, 4, 4, 5, 5, 6, 7, 8, 8, 8]);
  });

  const souk = STORE_ITEMS.filter(
    (i) => i.type !== 'car_skin' && i.type !== 'sticker',
  );

  it('Souk shared: 6 with the Daily Deal, ≥2 RC, ≤2 per category, ≤2 Legendary+ (#11–13)', () => {
    const deal = item('UGL-005');
    const { shared, backfill } = soukShared(
      souk,
      noStat,
      new Set(),
      new Set(),
      deal,
      S,
      at(40),
    );
    expect(shared).toHaveLength(6);
    expect(shared[0]).toBe('UGL-005');
    const items = shared.map(item);
    expect(
      items.filter((i) => i.priceRc !== null).length,
    ).toBeGreaterThanOrEqual(2);
    expect(
      items.filter((i) => ['legendary', 'royal'].includes(i.rarity ?? ''))
        .length,
    ).toBeLessThanOrEqual(2);
    const perCat = new Map<string, number>();
    items.forEach((i) => perCat.set(i.type!, (perCat.get(i.type!) ?? 0) + 1));
    expect(Math.max(...perCat.values())).toBeLessThanOrEqual(2);
    expect(backfill.length).toBeGreaterThan(0);
    expect(backfill).not.toEqual(expect.arrayContaining(shared));
  });

  it('Souk: due items first, no item twice within 5 days', () => {
    const stat = (c: string): ItemStat =>
      c === 'TTL-009' ? EMPTY_STAT : { ...EMPTY_STAT, lastSharedAt: at(39) };
    const first = soukShared(souk, stat, new Set(), new Set(), null, S, at(40));
    expect(first.shared[0]).toBe('TTL-009');
    const next = soukShared(
      souk,
      noStat,
      new Set(first.shared),
      new Set(),
      null,
      S,
      at(41),
    );
    expect(next.shared.filter((c) => first.shared.includes(c))).toEqual([]);
  });

  it('pedestals: Mirage, Debut (else most wished), 2 Curated; owned cars backfill (#6–10)', () => {
    const pool = ['CAR-002', 'CAR-003', 'CAR-004', 'CAR-005', 'CAR-014'].map(
      item,
    );
    const stat = (c: string): ItemStat => ({
      ...EMPTY_STAT,
      wishlists: c === 'CAR-014' ? 5 : 0,
      itemViews: c === 'CAR-003' ? 2 : 0,
    });
    const list = pedestals({
      pool,
      stat,
      mirage: 'CAR-004',
      debut: 'CAR-005',
      curated: [],
      onPedestalWithin: () => new Set(),
      returnedCars: [],
      cfg: S,
    });
    expect(list).toEqual([
      { slot: 'mirage', code: 'CAR-004' },
      { slot: 'debut', code: 'CAR-005' },
      { slot: 'curated', code: 'CAR-014' },
      { slot: 'curated', code: 'CAR-003' },
    ]);
    const noDebut = pedestals({
      pool,
      stat,
      mirage: null,
      debut: null,
      curated: ['CAR-002'],
      onPedestalWithin: () => new Set(),
      returnedCars: [],
      cfg: S,
    });
    expect(noDebut[0]).toEqual({ slot: 'debut', code: 'CAR-014' });
    expect(noDebut[1]).toEqual({ slot: 'curated', code: 'CAR-002' });
    const mine = personalPedestals(
      list,
      ['CAR-014', 'CAR-003', 'CAR-002', 'CAR-004', 'CAR-005'],
      new Set(['CAR-005']),
    );
    expect(mine.map((p) => [p.slot, p.code, p.backfilled])).toEqual([
      ['mirage', 'CAR-004', false],
      ['debut', 'CAR-002', true],
      ['curated', 'CAR-014', false],
      ['curated', 'CAR-003', false],
    ]);
    const all = new Set([
      'CAR-002',
      'CAR-003',
      'CAR-004',
      'CAR-005',
      'CAR-014',
    ]);
    expect(personalPedestals(list, [...all], all)).toEqual([]);
  });

  it('Spotlight: debut accessory → returned → Earned Edition → event → top seller (#14)', () => {
    const pool = ['RIM-003', 'UGL-002', 'DEC-004'].map(item);
    const order = spotlightOrder({
      pool,
      stat: (c) => ({ ...EMPTY_STAT, purchases: c === 'DEC-004' ? 3 : 0 }),
      debutAccessories: [],
      returnedAccessories: ['UGL-002'],
      earnedEditions: [],
      eventItems: [],
    });
    expect(order.slice(0, 2)).toEqual([
      { code: 'UGL-002', tag: 'BACK' },
      { code: 'DEC-004', tag: 'TOP_SELLER' },
    ]);
  });

  it('For You: wishlist (soonest affordable) → viewed 7 days → most-bought category (#15, #17)', () => {
    const pool = ['RIM-003', 'RIM-004', 'UGL-002', 'DEC-004', 'TTL-004'].map(
      item,
    );
    const picks = forYou({
      pool,
      stat: noStat,
      owned: new Set(['RIM-004']),
      shelf: new Set(['DEC-004']),
      wishlist: [
        { code: 'UGL-002', at: at(1) },
        { code: 'TTL-004', at: at(2) },
        { code: 'RIM-004', at: at(0) },
      ],
      views: [],
      boughtByType: new Map(),
      balances: { rc: 2000, rg: 0 },
      count: 2,
      viewDays: 7,
      now: at(10),
    });
    expect(picks).toEqual(['TTL-004', 'UGL-002']);
  });

  it('BF70 · TC-328: a new Captain (no wishlist, views or purchases) still gets 2 For You items: the best-sellers (#11)', () => {
    const pool = ['RIM-003', 'RIM-004', 'UGL-002', 'DEC-004', 'TTL-004'].map(
      item,
    );
    const sold: Record<string, number> = {
      'TTL-004': 9,
      'DEC-004': 8,
      'UGL-002': 5,
    };
    const stat = (c: string) => ({ ...noStat(), purchases: sold[c] ?? 0 });
    const input = {
      pool,
      stat,
      owned: new Set(['TTL-004']),
      shelf: new Set<string>(),
      wishlist: [],
      views: [],
      boughtByType: new Map<string, number>(),
      balances: { rc: 2000, rg: 0 },
      count: 2,
      viewDays: 7,
      now: at(10),
    };
    expect(forYou(input)).toEqual(['DEC-004', 'UGL-002']);
    // #15 keeps its order: the most-bought category first, the rest fills up.
    expect(
      forYou({
        ...input,
        owned: new Set(['RIM-004']),
        boughtByType: new Map([[item('RIM-003').type as string, 1]]),
      }),
    ).toEqual(['RIM-003', 'TTL-004']);
    // A wishlist of one: the second slot is filled too.
    expect(
      forYou({ ...input, wishlist: [{ code: 'RIM-004', at: at(1) }] }),
    ).toEqual(['RIM-004', 'DEC-004']);
  });

  it('rest candidates: bottom 15 % of the category in 2 cycles, protected never (#18–20)', () => {
    const pool = Array.from(
      { length: 10 },
      (_, i) => ({ ...item('RIM-003'), code: `RIM-9${i}0` }) as CatalogItem,
    );
    const scores = new Map(pool.map((p, i) => [p.code, i]));
    expect(restCandidates(pool, [scores, scores], new Set(), S)).toEqual([
      'RIM-900',
    ]);
    expect(restCandidates(pool, [scores], new Set(), S)).toEqual([]);
    expect(
      restCandidates(pool, [scores, scores], new Set(['RIM-900']), S),
    ).toEqual([]);
  });
});

describe('M17 Souk per player (Store Design #3, Surfacing #11, #15, #16)', () => {
  // RC-x = RC-priced, RG-x = RG only
  const fake = (c: string) =>
    ({
      code: c,
      type: c.startsWith('RC') ? 'rim' : 'decal',
      priceRc: c.startsWith('RC') ? 1000 : null,
    }) as unknown as CatalogItem;

  it('the Spotlight item never repeats on the shelf; owned items backfill', () => {
    const r = playerSouk({
      shared: ['RG-1', 'RC-1', 'RC-2', 'RG-2', 'RG-3', 'RG-4'],
      backfill: ['RG-5', 'RC-3'],
      spotlight: ['RG-2', 'RG-9'],
      owned: new Set(['RG-1']),
      dealCode: null,
      rcMin: 2,
      item: fake,
    });
    expect(r.spotlight).toBe('RG-2');
    expect(r.shared).not.toContain('RG-2');
    expect(r.shared).not.toContain('RG-1');
    expect(r.shared).toHaveLength(6);
  });

  it('keeps 2 RC-priced items after owned swaps; the Daily Deal is never the Spotlight', () => {
    const r = playerSouk({
      shared: ['DEAL', 'RC-1', 'RC-2', 'RG-1', 'RG-2', 'RG-3'],
      backfill: ['RG-4', 'RG-5', 'RC-3'],
      spotlight: ['DEAL', 'RG-9'],
      owned: new Set(['RC-1']),
      dealCode: 'DEAL',
      rcMin: 2,
      item: fake,
    });
    expect(r.spotlight).toBe('RG-9');
    expect(r.shared[0]).toBe('DEAL');
    expect(r.shared.filter((c) => c.startsWith('RC'))).toHaveLength(2);
    expect(r.shared).toContain('RC-3');
  });

  it('For You step 3 counts purchases per type', () => {
    const m = boughtByType(['RC-1', 'RC-2', 'RG-1', 'NOPE'], (c) =>
      c === 'NOPE' ? null : fake(c),
    );
    expect(m.get('rim')).toBe(2);
    expect(m.get('decal')).toBe(1);
  });
});

describe('M17 dev-only sale switch (Play Mode)', () => {
  it('STORE_DEV_SALE works outside production only, 25–39 %', () => {
    expect(devSalePct({ STORE_DEV_SALE: '30' } as NodeJS.ProcessEnv)).toBe(30);
    expect(
      devSalePct({
        STORE_DEV_SALE: '30',
        NODE_ENV: 'production',
      } as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(
      devSalePct({ STORE_DEV_SALE: '45' } as NodeJS.ProcessEnv),
    ).toBeNull();
    expect(devSalePct({} as NodeJS.ProcessEnv)).toBeNull();
  });
});

describe('M17 store config key', () => {
  it('defaults are valid', () => {
    expect(storeSchema.safeParse(STORE_DEFAULTS).success).toBe(true);
  });

  it('bundles are paused by default; a saved payload without the switch reads off', () => {
    expect(STORE_DEFAULTS.bundles_enabled).toBe(false);
    const { bundles_enabled: _omit, ...old } = STORE_DEFAULTS;
    const parsed = storeSchema.parse(old);
    expect(parsed.bundles_enabled).toBe(false);
    expect(
      storeSchema.parse({ ...STORE_DEFAULTS, bundles_enabled: true })
        .bundles_enabled,
    ).toBe(true);
  });

  it('sales: 3–5 days, 25–50 %, RG non-Royal items only', () => {
    const sale = (o: object) =>
      storeSchema.safeParse({
        ...STORE_DEFAULTS,
        sales: [
          {
            id: 'SAL-04',
            name: 'White Friday',
            starts_at: '2027-11-26T00:00:00.000Z',
            ends_at: '2027-11-29T00:00:00.000Z',
            items: [{ item: 'RIM-005', pct: 40 }],
            ...o,
          },
        ],
      }).success;
    expect(sale({})).toBe(true);
    expect(sale({ ends_at: '2027-11-27T00:00:00.000Z' })).toBe(false);
    expect(sale({ items: [{ item: 'RIM-005', pct: 55 }] })).toBe(false);
    expect(sale({ items: [{ item: 'RIM-007', pct: 30 }] })).toBe(false);
    expect(sale({ items: [{ item: 'RIM-001', pct: 30 }] })).toBe(false);
    expect(sale({ items: [{ item: 'CAR-030', pct: 30 }] })).toBe(false);
  });

  it('drops open Thursday 8 PM GST with store cars only', () => {
    const bad = (d: object) =>
      storeSchema.safeParse({
        ...STORE_DEFAULTS,
        drops: [drops[0], { ...drops[1], ...d }],
      }).success;
    expect(bad({})).toBe(true);
    expect(bad({ at: '2027-01-15T16:00:00.000Z' })).toBe(false);
    expect(bad({ cars: ['CAR-031'] })).toBe(false);
  });

  it('Daily Deal depth stays in the 20–30 % band', () => {
    expect(
      storeSchema.safeParse({
        ...STORE_DEFAULTS,
        daily_deal: { enabled: true, depth_pct: 35, overrides: [] },
      }).success,
    ).toBe(false);
  });
});

describe('M17 owned codes', () => {
  it('maps the inventory owned lists and stickers to item ids', () => {
    const doc = {
      ownCarSkins: [{ assetId: 2 }],
      ownRims: [{ assetId: 3 }],
      stickerCodes: ['STK-S01'],
    };
    expect([...ownedCodes(doc)].sort()).toEqual([
      'CAR-004',
      'RIM-003',
      'STK-S01',
    ]);
    expect(ownedCodes(null).size).toBe(0);
  });
});
