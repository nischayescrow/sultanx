import { AssetRarity, AssetType } from '../assetData/schemas/assetData.schema';
import type { CatalogItem } from './catalog.data';

/**
 * Catalog rules (GDD Categories, Rarity & Currency + Store Catalog + Car
 * Instance & Kit). `errors` break a rule and fail the build's unit test;
 * `bandNotes` are Store Catalog prices outside the Categories band. The Store
 * Catalog price is authoritative (Handoff §4), so a band note is reported to
 * Ashish, not changed here.
 */

/** Categories › Rarity & Prices: price band per rarity (accessories). */
export const PRICE_BANDS: Readonly<
  Record<string, { rc?: [number, number]; rg?: [number, number] }>
> = {
  common: { rc: [300, 1500] },
  rare: { rc: [2000, 10000], rg: [150, 1000] },
  epic: { rg: [600, 3000] },
  legendary: { rg: [1500, 6000] },
  royal: { rg: [2500, 10000] },
};

/** Car Instance & Kit #14: themed car price by rarity. */
export const CAR_PRICES: Readonly<
  Record<string, { rc?: number; rg?: number }>
> = {
  common: { rc: 2000 },
  rare: { rc: 10000, rg: 1000 },
  epic: { rg: 3000 },
  legendary: { rg: 6000 },
  royal: { rg: 10000 },
};

/** Store Catalog › Stickers: price ladder (floor of each band). */
export const STICKER_PRICES: Readonly<
  Record<string, { rc?: number; rg?: number }>
> = {
  common: { rc: 300 },
  rare: { rc: 2000, rg: 150 },
  epic: { rg: 600 },
  legendary: { rg: 1500 },
  royal: { rg: 2500 },
};

/** Store Catalog #4: Earned Editions are RC-only, 5,000–10,000 RC. */
export const EARNED_EDITION_RC: [number, number] = [5000, 10000];

/** RC buys Common & Rare; RG buys Rare, Epic, Legendary, Royal (Categories #3). */
const RC_RARITIES = new Set<string>([AssetRarity.COMMON, AssetRarity.RARE]);
const RG_RARITIES = new Set<string>([
  AssetRarity.RARE,
  AssetRarity.EPIC,
  AssetRarity.LEGENDARY,
  AssetRarity.ROYAL,
]);

/** Item sources that are never priced (reward / grant only). */
const UNPRICED_SOURCES = new Set([
  'starter',
  'vip',
  'tournament',
  'rank',
  'daily',
  'daily_exclusive',
  'bp',
  'kit',
  'model',
]);

/** Only cosmetics (and the Rename Card, type null) are catalog items. */
const ITEM_TYPES = new Set<AssetType | null>([
  null,
  AssetType.CHARACTER,
  AssetType.NAME_FRAME,
  AssetType.PHOTO,
  AssetType.PHOTO_FRAME,
  AssetType.PLAYER_TITLE,
  AssetType.EXHAUST_FX,
  AssetType.NEON_UNDERGLOW,
  AssetType.PLATE_DECORATION,
  AssetType.DECAL,
  AssetType.DRIFT_TRAIL,
  AssetType.ENGINE_SOUND,
  AssetType.HORN_SOUND,
  AssetType.RIM,
  AssetType.CAR_SKIN,
  AssetType.CAR_MODEL,
  AssetType.STICKER,
]);

const CODE = /^[A-Z]{3}-(\d{3}|S\d{2}|M\d{2})(-K\d)?$/;
const RETIRED = /^(EMO|STP|CMP)-/;

const inBand = (value: number, [lo, hi]: [number, number]) =>
  value >= lo && value <= hi;

export interface CatalogCheck {
  errors: string[];
  bandNotes: string[];
}

export function checkCatalog(items: readonly CatalogItem[]): CatalogCheck {
  const errors: string[] = [];
  const bandNotes: string[] = [];
  const codes = new Set<string>();
  const refs = new Set<string>();
  const byCode = new Map(items.map((item) => [item.code, item]));
  const packPhotos = new Map<number, string>();

  for (const item of items) {
    const { code } = item;
    const err = (msg: string) => errors.push(`${code}: ${msg}`);

    if (codes.has(code)) err('duplicate item id');
    codes.add(code);
    if (!CODE.test(code)) err('not a PREFIX-### item id');
    if (RETIRED.test(code)) err('removed category (EMO / STP / CMP)');
    if (!ITEM_TYPES.has(item.type)) err(`type ${item.type} is not an item`);

    if (item.type) {
      if (item.assetId === null) err('no asset id');
      const ref = `${item.type}:${item.assetId}`;
      if (refs.has(ref)) err(`asset id clash ${ref}`);
      refs.add(ref);
    }

    const rc = item.priceRc;
    const rg = item.priceRg;
    const priced = rc !== null || rg !== null;
    const rarity = item.rarity ?? '';

    if (priced && (item.neverSold || UNPRICED_SOURCES.has(item.source))) {
      err(`never-sold (${item.source}) item has a price`);
    }
    if (priced && item.free) err('free item has a price');
    if (rarity === AssetRarity.UNCOMMON && priced) {
      err('Uncommon is reward-only, never sold');
    }
    if (rc !== null && !RC_RARITIES.has(rarity) && !item.earnedEdition) {
      err(
        `RC price on a ${rarity || 'no-rarity'} item (RC buys Common & Rare)`,
      );
    }
    if (rg !== null && item.type && !RG_RARITIES.has(rarity)) {
      err(`RG price on a ${rarity || 'no-rarity'} item (RG buys Rare and up)`);
    }
    if (item.earnedEdition) {
      if (rg !== null) err('Earned Edition is RC-only');
      if (rc === null || !inBand(rc, EARNED_EDITION_RC)) {
        err('Earned Edition must cost 5,000–10,000 RC');
      }
    }
    if (rarity === AssetRarity.ROYAL && priced && !item.limited) {
      err('a sold Royal item is Limited');
    }

    // Starter Stickers: free, hidden, never sold.
    if (/^STK-S\d{2}$/.test(code)) {
      if (!item.free || !item.hidden || !item.neverSold || priced) {
        err('Starter Sticker must be free, hidden and never sold');
      }
    }
    for (const photo of item.photos ?? []) {
      if (!code.startsWith('PHO-')) err('only photo packs list photos');
      const other = packPhotos.get(photo);
      if (other) err(`photo ${photo} is also in ${other}`);
      packPhotos.set(photo, code);
    }
    if (item.source === 'daily_exclusive' && !item.neverSold) {
      err('Day 7 exclusive must be never-sold');
    }

    // Kits (Car Instance & Kit #5–9).
    if (item.source === 'kit') {
      const car = item.carCode ? byCode.get(item.carCode) : undefined;
      if (!car || car.type !== AssetType.CAR_SKIN)
        err('kit item without a car');
      if (!code.startsWith(`${item.carCode}-K`))
        err('kit id is not car id + -K#');
      if (!item.neverSold) err('kit items are never sold standalone');
      if (item.type === AssetType.NUMBER_PLATE_NUMBER) {
        err('plates are never in kits');
      }
    }
    if (item.type === AssetType.CAR_SKIN) {
      if (!item.kit?.length) err('themed car without a kit');
      for (const k of item.kit ?? []) {
        if (byCode.get(k)?.carCode !== code) err(`kit item ${k} missing`);
      }
      if (!item.modelCode && !item.placeholder)
        err('themed car without a model');
      if (item.source === 'store' && priced) {
        const want = CAR_PRICES[rarity];
        if (!want || (want.rc ?? null) !== rc || (want.rg ?? null) !== rg) {
          err(
            `car price ${rc ?? '-'} RC / ${rg ?? '-'} RG is not the ${rarity} car price`,
          );
        }
      }
      continue;
    }

    // Accessory / identity price bands (Store Catalog wins; notes only).
    if (!priced || item.earnedEdition || !item.type) continue;
    if (item.type === AssetType.STICKER) {
      const want = STICKER_PRICES[rarity];
      if (!want || (want.rc ?? null) !== rc || (want.rg ?? null) !== rg) {
        bandNotes.push(
          `${code}: sticker price is not the ${rarity} ladder price`,
        );
      }
      continue;
    }
    const band = PRICE_BANDS[rarity];
    if (rc !== null && band?.rc && !inBand(rc, band.rc)) {
      bandNotes.push(
        `${code}: ${rc} RC outside the ${rarity} band ${band.rc.join('–')} RC`,
      );
    }
    if (rg !== null && band?.rg && !inBand(rg, band.rg)) {
      bandNotes.push(
        `${code}: ${rg} RG outside the ${rarity} band ${band.rg.join('–')} RG`,
      );
    }
    if (item.type === AssetType.RIM) {
      const car = CAR_PRICES[rarity];
      const quarter = (v?: number) => (v === undefined ? null : v / 4);
      if (quarter(car?.rc) !== rc || quarter(car?.rg) !== rg) {
        bandNotes.push(
          `${code}: rim price is not ¼ of the ${rarity} car price`,
        );
      }
    }
  }

  return { errors, bandNotes };
}

/**
 * M26c · ADM-15b price checks for one item (Lobby Config #31, Store Catalog
 * #11, Categories › Rarity & Prices). `issues` refuse the change (a price
 * outside the band needs a GDD change first); `warnings` are shown only
 * (Rim = ¼ of the car price and the sticker ladder are pricing guides: the
 * ADM-15c board itself reprices RIM-003 to 2,200 RC / 220 RG, "inside").
 */
export function priceChecks(item: CatalogItem): {
  issues: string[];
  warnings: string[];
} {
  const issues: string[] = [];
  const warnings: string[] = [];
  const rc = item.priceRc;
  const rg = item.priceRg;
  const priced = rc !== null || rg !== null;
  const rarity = item.rarity ?? '';
  const sold =
    !item.neverSold &&
    !item.free &&
    !item.hidden &&
    !UNPRICED_SOURCES.has(item.source);

  for (const [label, v] of [
    ['RC', rc],
    ['RG', rg],
  ] as const) {
    if (v !== null && (!Number.isInteger(v) || v <= 0)) {
      issues.push(`${label} price must be a whole number above 0`);
    }
  }
  if (!sold) {
    if (priced) issues.push('this item is never sold, so it has no price');
    return { issues, warnings };
  }
  // The Rename Card (no type, no rarity) is priced per pack (Store Catalog #5).
  if (!item.type) return { issues, warnings };
  if (!priced) issues.push('a store item needs a price');
  if (rarity === AssetRarity.UNCOMMON) {
    issues.push('Uncommon is reward-only, never sold');
    return { issues, warnings };
  }
  if (item.earnedEdition) {
    if (rg !== null) issues.push('an Earned Edition is RC only');
    if (rc === null || !inBand(rc, EARNED_EDITION_RC)) {
      issues.push('an Earned Edition costs 5,000–10,000 RC');
    }
    return { issues, warnings };
  }
  if (rc !== null && !RC_RARITIES.has(rarity)) {
    issues.push(
      `RC buys Common and Rare only (this item is ${rarity || 'unrated'})`,
    );
  }
  if (rg !== null && !RG_RARITIES.has(rarity)) {
    issues.push(
      `RG buys Rare and up only (this item is ${rarity || 'unrated'})`,
    );
  }
  if (rarity === AssetRarity.RARE && priced && (rc === null || rg === null)) {
    issues.push('a Rare item shows both prices (RC and RG)');
  }
  if (rarity === AssetRarity.ROYAL && !item.limited) {
    issues.push('a sold Royal item is Limited');
  }

  if (item.type === AssetType.CAR_SKIN) {
    const want = CAR_PRICES[rarity];
    if (!want || (want.rc ?? null) !== rc || (want.rg ?? null) !== rg) {
      const fmt = want
        ? [want.rc && `${want.rc} RC`, want.rg && `${want.rg} RG`]
            .filter(Boolean)
            .join(' / ')
        : 'none';
      issues.push(`a ${rarity} car costs ${fmt} (Categories › car price)`);
    }
    return { issues, warnings };
  }

  const band = PRICE_BANDS[rarity];
  if (rc !== null && band?.rc && !inBand(rc, band.rc)) {
    issues.push(
      `${rc} RC is outside the ${rarity} band ${band.rc[0]}–${band.rc[1]} RC`,
    );
  }
  if (rg !== null && band?.rg && !inBand(rg, band.rg)) {
    issues.push(
      `${rg} RG is outside the ${rarity} band ${band.rg[0]}–${band.rg[1]} RG`,
    );
  }
  if (item.type === AssetType.STICKER) {
    const want = STICKER_PRICES[rarity];
    if (want && ((want.rc ?? null) !== rc || (want.rg ?? null) !== rg)) {
      warnings.push(`stickers sit at the floor of the ${rarity} band`);
    }
  }
  if (item.type === AssetType.RIM) {
    const car = CAR_PRICES[rarity];
    const quarter = (v?: number) => (v === undefined ? null : v / 4);
    if (quarter(car?.rc) !== rc || quarter(car?.rg) !== rg) {
      warnings.push(`a ${rarity} rim is usually ¼ of the car price`);
    }
  }
  return { issues, warnings };
}

/** M26c: Draft and Archived items are never offered (ADM-15 lifecycle). */
export function isOffered(item: CatalogItem): boolean {
  return item.lifecycle !== 'draft' && item.lifecycle !== 'archived';
}

/**
 * BF70 (user 2026-12-17): a photo pack with photos still to be made is off
 * sale until they exist (Royal Pack: 4 of 6). Desert Pack (user 2026-12-18):
 * its first photo is the blank starter portrait every Captain owns, so it is
 * off sale until Smit's photo for that place exists. Owners keep the pack; it
 * sells again when `photosToMake` is 0. Kept apart from `isSellable`, so a stored store
 * config that names the pack stays valid.
 */
export function isComplete(item: CatalogItem): boolean {
  return !item.photosToMake;
}

/** True when the item may be offered for sale (store front, M17). */
export function isSellable(item: CatalogItem): boolean {
  return (
    isOffered(item) &&
    !item.neverSold &&
    !item.hidden &&
    !item.free &&
    !UNPRICED_SOURCES.has(item.source) &&
    item.rarity !== AssetRarity.UNCOMMON &&
    (item.priceRc !== null || item.priceRg !== null)
  );
}
