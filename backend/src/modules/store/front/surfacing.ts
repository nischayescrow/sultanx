import type { CatalogItem } from '../../catalog/catalog.data';
import type { StoreConfig } from '../../config/keys/store.schema';
import { DAY_MS } from './store-calendar';
import { CATALOG_ORDER, rarityRank } from './store-items';

/**
 * M17 · Surfacing Engine (DECIDED 2026-10-26, #17 2026-11-03). Pure fill
 * rules; the service persists each shared assignment (the 21-day guarantee
 * counts the shared assignment, #10) and backfills owned items per player.
 */

export type Surfacing = StoreConfig['surfacing'];

export interface ItemStat {
  /** Last shared surfacing (pedestal, Featured strip, shared Souk slot). */
  lastSharedAt: Date | null;
  /** Shared-slot views (one per player per slot period). */
  views: number;
  purchases: number;
  wishlists: number;
  testDrives: number;
  itemViews: number;
}

export const EMPTY_STAT: ItemStat = {
  lastSharedAt: null,
  views: 0,
  purchases: 0,
  wishlists: 0,
  testDrives: 0,
  itemViews: 0,
};

/** Purchases per 1,000 shared views (Surfacing #18). */
export function performanceScore(s: ItemStat): number {
  return s.views > 0 ? (s.purchases * 1000) / s.views : 0;
}

/** Interest for the Curated pedestals and owned backfill: wishlists, test drives, item views (#8). */
export function interestScore(s: ItemStat): number {
  return s.wishlists + s.testDrives + s.itemViews;
}

const daysSince = (at: Date | null, now: Date) =>
  at ? (now.getTime() - at.getTime()) / DAY_MS : Number.POSITIVE_INFINITY;

const byCatalog = (a: CatalogItem, b: CatalogItem) =>
  (CATALOG_ORDER.get(a.code) ?? 0) - (CATALOG_ORDER.get(b.code) ?? 0);

/**
 * Shared fill order: due items first (Re-Drop returns in their first 7 days,
 * then ≥ due_days since the last shared surfacing, most overdue first), then
 * the highest performance score (#9, #13, #26).
 */
export function fillOrder(
  pool: readonly CatalogItem[],
  stat: (code: string) => ItemStat,
  returnedDue: ReadonlySet<string>,
  dueDays: number,
  now: Date,
): CatalogItem[] {
  const due = (i: CatalogItem) =>
    returnedDue.has(i.code)
      ? 2
      : daysSince(stat(i.code).lastSharedAt, now) >= dueDays
        ? 1
        : 0;
  return [...pool].sort((a, b) => {
    const d = due(b) - due(a);
    if (d) return d;
    if (due(a) === 1) {
      const od =
        daysSince(stat(b.code).lastSharedAt, now) -
        daysSince(stat(a.code).lastSharedAt, now);
      if (od && Number.isFinite(od)) return od;
    }
    const s = performanceScore(stat(b.code)) - performanceScore(stat(a.code));
    return s || byCatalog(a, b);
  });
}

/** Featured strip slots: ceil(pool ÷ 6), 4–8; hidden below 9 cars (#2). */
export function featuredSlots(poolSize: number, cfg: Surfacing): number {
  if (poolSize < cfg.strip_from_cars) return 0;
  return Math.min(
    cfg.strip_max,
    Math.max(cfg.strip_min, Math.ceil(poolSize / 6)),
  );
}

/**
 * Featured strip for one 3-day period: fill order, no car twice within
 * `strip_no_repeat_days` (relaxed only when the pool runs short). Returns the
 * shared slots and the backfill order for players who own a slot's car.
 */
export function featuredStrip(
  pool: readonly CatalogItem[],
  stat: (code: string) => ItemStat,
  recent: ReadonlySet<string>,
  returnedDue: ReadonlySet<string>,
  cfg: Surfacing,
  now: Date,
): { shared: string[]; backfill: string[] } {
  const f = featuredSlots(pool.length, cfg);
  if (!f) return { shared: [], backfill: [] };
  const order = fillOrder(pool, stat, returnedDue, cfg.due_days, now);
  const fresh = order.filter((i) => !recent.has(i.code));
  const all = [...fresh, ...order.filter((i) => recent.has(i.code))].map(
    (i) => i.code,
  );
  return { shared: all.slice(0, f), backfill: all.slice(f) };
}

export type PedestalSlot = 'mirage' | 'debut' | 'curated';

export interface PedestalInput {
  pool: readonly CatalogItem[];
  stat: (code: string) => ItemStat;
  /** This week's Car Grab car (config or the first released stack car). */
  mirage: string | null;
  /** The current drop's debut car, or null in a week with no new car. */
  debut: string | null;
  /** Live-ops picks of the Friday retro (0–2). */
  curated: readonly string[];
  /** Cars on a pedestal in the last N weeks (debut fallback, curated rest). */
  onPedestalWithin: (weeks: number) => ReadonlySet<string>;
  /** A returned car may take a Curated pedestal in its Re-Drop week (#26). */
  returnedCars: readonly string[];
  cfg: Surfacing;
}

/**
 * The 4 shared pedestals (#6–8; Store Design #1): Mirage, Debut (else the
 * most-wishlisted car not on a pedestal in 4 weeks), 2 Curated (live ops,
 * else the engine's top by interest among cars off a pedestal for 6 weeks;
 * a returned car first in its Re-Drop week). Cars outside the pool drop out.
 */
export function pedestals(input: PedestalInput): {
  slot: PedestalSlot;
  code: string;
}[] {
  const inPool = new Set(input.pool.map((i) => i.code));
  const taken = new Set<string>();
  const out: { slot: PedestalSlot; code: string }[] = [];
  const put = (slot: PedestalSlot, code: string | null) => {
    if (!code || !inPool.has(code) || taken.has(code)) return false;
    taken.add(code);
    out.push({ slot, code });
    return true;
  };
  const byInterest = (a: CatalogItem, b: CatalogItem) =>
    interestScore(input.stat(b.code)) - interestScore(input.stat(a.code)) ||
    byCatalog(a, b);

  put('mirage', input.mirage);
  if (!put('debut', input.debut)) {
    const recent = input.onPedestalWithin(input.cfg.debut_fallback_weeks);
    const wished = [...input.pool]
      .filter((i) => !recent.has(i.code) && !taken.has(i.code))
      .sort(
        (a, b) =>
          input.stat(b.code).wishlists - input.stat(a.code).wishlists ||
          byInterest(a, b),
      );
    put('debut', wished[0]?.code ?? null);
  }
  let curated = 0;
  for (const code of [...input.returnedCars, ...input.curated]) {
    if (curated >= 2) break;
    if (put('curated', code)) curated++;
  }
  if (curated < 2) {
    const rested = input.onPedestalWithin(input.cfg.curated_rest_weeks);
    const proposals = [...input.pool]
      .filter((i) => !rested.has(i.code) && !taken.has(i.code))
      .sort(byInterest);
    for (const item of proposals) {
      if (curated >= 2) break;
      if (put('curated', item.code)) curated++;
    }
  }
  return out;
}

/** Engine proposal for the Friday retro: top 3 by interest off a pedestal for 6 weeks (#8). */
export function curatedProposals(
  pool: readonly CatalogItem[],
  stat: (code: string) => ItemStat,
  rested: ReadonlySet<string>,
): string[] {
  return [...pool]
    .filter((i) => !rested.has(i.code))
    .sort(
      (a, b) =>
        interestScore(stat(b.code)) - interestScore(stat(a.code)) ||
        byCatalog(a, b),
    )
    .slice(0, 3)
    .map((i) => i.code);
}

/**
 * Per player: a pedestal holding an owned car shows the next car in rank
 * (interest order) the player doesn't own and not already on the floor; else
 * the slot is hidden (#10).
 */
export function personalPedestals(
  shared: readonly { slot: PedestalSlot; code: string }[],
  rankOrder: readonly string[],
  owned: ReadonlySet<string>,
): { slot: PedestalSlot; code: string; backfilled: boolean }[] {
  const onFloor = new Set(
    shared.filter((p) => !owned.has(p.code)).map((p) => p.code),
  );
  const next = rankOrder.filter((c) => !owned.has(c) && !onFloor.has(c));
  const out: { slot: PedestalSlot; code: string; backfilled: boolean }[] = [];
  for (const p of shared) {
    if (!owned.has(p.code)) {
      out.push({ ...p, backfilled: false });
      continue;
    }
    const code = next.shift();
    if (code) {
      onFloor.add(code);
      out.push({ slot: p.slot, code, backfilled: true });
    }
  }
  return out;
}

const category = (i: CatalogItem) => i.type ?? 'other';
const legendaryPlus = (i: CatalogItem) => rarityRank(i) >= 4;
const commonRare = (i: CatalogItem) => rarityRank(i) <= 2;
const rcPriced = (i: CatalogItem) => i.priceRc !== null;

/**
 * Souk shared slots for one day (#11–13; Store Catalog #3): the Daily Deal
 * first, then fill order with the mix (max 2 per category, max 2
 * Legendary+, ≥1 Common/Rare) and ≥2 RC-priced items; no item twice within
 * 5 days (relaxed only when the pool runs short). The backfill continues the
 * order for players who own a shared item (#12).
 */
export function soukShared(
  pool: readonly CatalogItem[],
  stat: (code: string) => ItemStat,
  recent: ReadonlySet<string>,
  returnedDue: ReadonlySet<string>,
  deal: CatalogItem | null,
  cfg: Surfacing,
  now: Date,
): { shared: string[]; backfill: string[] } {
  const order = fillOrder(pool, stat, returnedDue, cfg.due_days, now).filter(
    (i) => i.code !== deal?.code,
  );
  const cands = [
    ...order.filter((i) => !recent.has(i.code)),
    ...order.filter((i) => recent.has(i.code)),
  ];
  const picks: CatalogItem[] = deal ? [deal] : [];
  const fits = (i: CatalogItem, set: readonly CatalogItem[]) =>
    set.filter((p) => category(p) === category(i)).length <
      cfg.souk_max_per_category &&
    (!legendaryPlus(i) ||
      set.filter(legendaryPlus).length < cfg.souk_max_legendary_plus);

  for (const i of cands) {
    if (picks.length >= cfg.souk_shared) break;
    if (fits(i, picks)) picks.push(i);
  }
  // Too few distinct categories: fill the rest without the mix caps.
  for (const i of cands) {
    if (picks.length >= cfg.souk_shared) break;
    if (!picks.includes(i)) picks.push(i);
  }

  const enforce = (want: (i: CatalogItem) => boolean, min: number) => {
    let have = picks.filter(want).length;
    for (const i of cands) {
      if (have >= min) break;
      if (picks.includes(i) || !want(i)) continue;
      // Replace the lowest-ranked pick that is not the deal and doesn't count.
      for (let k = picks.length - 1; k >= 0; k--) {
        const p = picks[k];
        if (p === deal || want(p)) continue;
        const rest = picks.filter((_, j) => j !== k);
        if (!fits(i, rest)) continue;
        picks.splice(k, 1, i);
        have++;
        break;
      }
    }
  };
  enforce(rcPriced, cfg.souk_rc_min);
  enforce(commonRare, cfg.souk_min_common_rare);

  const shared = picks.map((i) => i.code);
  const backfill = cands
    .filter((i) => !shared.includes(i.code))
    .slice(0, 12)
    .map((i) => i.code);
  return { shared, backfill };
}

/**
 * A player's Souk Today (Store Design #3, Surfacing #11, #16): the Spotlight is
 * the first unowned entry of its order that isn't the Daily Deal; the shared
 * six skip owned items and the Spotlight item (8 items plus one Spotlight
 * slot, never the same item twice), filling from the backfill; at least
 * `rcMin` RC-priced items stay on the shared six after the swaps.
 */
export function playerSouk(input: {
  shared: readonly string[];
  backfill: readonly string[];
  spotlight: readonly string[];
  owned: ReadonlySet<string>;
  dealCode: string | null;
  rcMin: number;
  item: (code: string) => CatalogItem | null;
}): { shared: string[]; spotlight: string | null } {
  const spot =
    input.spotlight.find(
      (c) => !input.owned.has(c) && c !== input.dealCode && input.item(c),
    ) ?? null;
  const queue = [...input.shared, ...input.backfill].filter(
    (c, i, all) =>
      all.indexOf(c) === i &&
      !input.owned.has(c) &&
      c !== spot &&
      Boolean(input.item(c)),
  );
  const want = input.shared.length;
  const out = queue.slice(0, want);
  const isRc = (c: string) => {
    const i = input.item(c);
    return i ? rcPriced(i) : false;
  };
  let have = out.filter(isRc).length;
  for (const c of queue.slice(want)) {
    if (have >= input.rcMin) break;
    if (!isRc(c)) continue;
    for (let k = out.length - 1; k >= 0; k--) {
      if (out[k] === input.dealCode || isRc(out[k])) continue;
      out.splice(k, 1, c);
      have++;
      break;
    }
  }
  return { shared: out, spotlight: spot };
}

/** Purchases per item type (For You step 3, Surfacing #15). */
export function boughtByType(
  codes: readonly string[],
  item: (code: string) => CatalogItem | null,
): Map<string, number> {
  const m = new Map<string, number>();
  for (const c of codes) {
    const t = item(c)?.type as string | null | undefined;
    if (t) m.set(t, (m.get(t) ?? 0) + 1);
  }
  return m;
}

export type SpotlightTag = 'DEBUT' | 'BACK' | 'EARNED' | 'EVENT' | 'TOP_SELLER';

/**
 * Souk Spotlight order (#14; Store Design #7, #23): this week's new
 * standalone accessory → a returned accessory in Re-Drop week → the season's
 * Earned Edition → a live-event item → the top seller.
 */
export function spotlightOrder(input: {
  pool: readonly CatalogItem[];
  stat: (code: string) => ItemStat;
  debutAccessories: readonly string[];
  returnedAccessories: readonly string[];
  earnedEditions: readonly string[];
  eventItems: readonly string[];
}): { code: string; tag: SpotlightTag }[] {
  const inPool = new Set(input.pool.map((i) => i.code));
  const seen = new Set<string>();
  const out: { code: string; tag: SpotlightTag }[] = [];
  const add = (codes: readonly string[], tag: SpotlightTag) => {
    for (const c of codes) {
      if (!inPool.has(c) || seen.has(c)) continue;
      seen.add(c);
      out.push({ code: c, tag });
    }
  };
  add(input.debutAccessories, 'DEBUT');
  add(input.returnedAccessories, 'BACK');
  add(input.earnedEditions, 'EARNED');
  add(input.eventItems, 'EVENT');
  add(
    [...input.pool]
      .sort(
        (a, b) =>
          input.stat(b.code).purchases - input.stat(a.code).purchases ||
          performanceScore(input.stat(b.code)) -
            performanceScore(input.stat(a.code)) ||
          byCatalog(a, b),
      )
      .map((i) => i.code),
    'TOP_SELLER',
  );
  return out;
}

export interface ForYouInput {
  pool: readonly CatalogItem[];
  stat: (code: string) => ItemStat;
  owned: ReadonlySet<string>;
  /** Shared shelf + Spotlight codes shown to this player (never repeated). */
  shelf: ReadonlySet<string>;
  /** Wishlist codes with the time added. */
  wishlist: readonly { code: string; at: Date }[];
  /** Item detail views, newest first. */
  views: readonly { code: string; at: Date }[];
  /** Purchases per asset type by this player. */
  boughtByType: ReadonlyMap<string, number>;
  balances: { rc: number; rg: number };
  count: number;
  viewDays: number;
  now: Date;
}

/** The gap to afford an item (0 = affordable now), cheapest currency path. */
export function affordGap(
  i: CatalogItem,
  b: { rc: number; rg: number },
): number {
  const gaps: number[] = [];
  if (i.priceRc !== null) gaps.push(Math.max(0, i.priceRc - b.rc) / 10);
  if (i.priceRg !== null) gaps.push(Math.max(0, i.priceRg - b.rg));
  return gaps.length ? Math.min(...gaps) : Number.POSITIVE_INFINITY;
}

/**
 * The 2 personal For You slots (#15, #17: same order for every Captain):
 * wishlist items (soonest affordable first) → items viewed in the last 7
 * days but not bought → best-sellers in the player's most-bought category.
 * BF70 · TC-328: the shelf is 8 items for everyone (#11), so slots still
 * empty (a new Captain has no wishlist, views or purchases) take the Souk's
 * best-sellers of any category.
 */
export function forYou(input: ForYouInput): string[] {
  const inPool = new Map(input.pool.map((i) => [i.code, i]));
  const ok = (code: string) =>
    inPool.has(code) && !input.owned.has(code) && !input.shelf.has(code);
  const out: string[] = [];
  const add = (code: string) => {
    if (out.length < input.count && ok(code) && !out.includes(code))
      out.push(code);
  };
  [...input.wishlist]
    .filter((w) => ok(w.code))
    .sort(
      (a, b) =>
        affordGap(inPool.get(a.code)!, input.balances) -
          affordGap(inPool.get(b.code)!, input.balances) ||
        a.at.getTime() - b.at.getTime(),
    )
    .forEach((w) => add(w.code));
  const since = input.now.getTime() - input.viewDays * DAY_MS;
  input.views
    .filter((v) => v.at.getTime() >= since)
    .forEach((v) => add(v.code));
  const top = [...input.boughtByType.entries()].sort((a, b) => b[1] - a[1])[0];
  const bestSellers = [...input.pool].sort(
    (a, b) =>
      input.stat(b.code).purchases - input.stat(a.code).purchases ||
      byCatalog(a, b),
  );
  if (top) {
    bestSellers
      .filter((i) => (i.type as string | null) === top[0])
      .forEach((i) => add(i.code));
  }
  bestSellers.forEach((i) => add(i.code));
  return out;
}

/**
 * Rest candidates (#18–20): bottom `rest_bottom_pct` % of their category by
 * performance in each of the last `rest_cycles` cycles; protected items
 * (< 42 days past the drop, Earned Editions in season, items in a live deal)
 * never. `cycleScores` = per cycle (newest first) code → score.
 */
export function restCandidates(
  pool: readonly CatalogItem[],
  cycleScores: readonly ReadonlyMap<string, number>[],
  protectedCodes: ReadonlySet<string>,
  cfg: Surfacing,
): string[] {
  if (cycleScores.length < cfg.rest_cycles) return [];
  const bottom = (scores: ReadonlyMap<string, number>) => {
    const out = new Set<string>();
    const byCat = new Map<string, CatalogItem[]>();
    for (const i of pool) {
      if (!scores.has(i.code)) continue;
      byCat.set(category(i), [...(byCat.get(category(i)) ?? []), i]);
    }
    for (const items of byCat.values()) {
      const sorted = [...items].sort(
        (a, b) => scores.get(a.code)! - scores.get(b.code)! || byCatalog(a, b),
      );
      const n = Math.floor((sorted.length * cfg.rest_bottom_pct) / 100);
      sorted.slice(0, n).forEach((i) => out.add(i.code));
    }
    return out;
  };
  const sets = cycleScores.slice(0, cfg.rest_cycles).map(bottom);
  return pool
    .map((i) => i.code)
    .filter((c) => !protectedCodes.has(c) && sets.every((s) => s.has(c)));
}
