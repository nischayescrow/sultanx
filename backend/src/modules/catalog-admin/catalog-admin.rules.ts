import { AssetRarity, AssetType } from '../assetData/schemas/assetData.schema';
import type {
  CatalogItem,
  CatalogLifecycle,
  KitSlot,
} from '../catalog/catalog.data';
import { priceChecks } from '../catalog/catalog.rules';

/**
 * M26c · ADM-15 / 15b / 15c rules (pure). GDD: Lobby Config #11 + #31, Store
 * Catalog #1 + #11 + #12, Categories › ID Prefixes + Rarity & Prices, Car
 * Instance & Kit (kit ladder), Garage System › Starter Loadout.
 */

/** ADM-15 category tabs (board `ADM-LiveOps-Master` view `catalog`). */
export type CatalogTab =
  'Cars' | 'Identity' | 'Car accessories' | 'Stickers' | 'Utility';

export const CATALOG_TABS: readonly CatalogTab[] = [
  'Cars',
  'Identity',
  'Car accessories',
  'Stickers',
  'Utility',
];

interface PrefixDef {
  type: AssetType | null;
  tab: CatalogTab;
  label: string;
  /** Live ops may add new items with this prefix in ADM-15b. */
  creatable: boolean;
}

/** Categories › ID Prefixes (EMO / STP / CMP are retired or reserved). */
export const PREFIXES: Readonly<Record<string, PrefixDef>> = {
  CHR: {
    type: AssetType.CHARACTER,
    tab: 'Identity',
    label: 'Player Identity · Character',
    creatable: true,
  },
  NFR: {
    type: AssetType.NAME_FRAME,
    tab: 'Identity',
    label: 'Player Identity · Name Frame',
    creatable: true,
  },
  // A photo pack grants its build photos (asset ids in the client build): new packs come with a build.
  PHO: {
    type: AssetType.PHOTO,
    tab: 'Identity',
    label: 'Player Identity · Photo (preset pack)',
    creatable: false,
  },
  PFR: {
    type: AssetType.PHOTO_FRAME,
    tab: 'Identity',
    label: 'Player Identity · Photo Frame',
    creatable: true,
  },
  TTL: {
    type: AssetType.PLAYER_TITLE,
    tab: 'Identity',
    label: 'Player Identity · Player Title',
    creatable: true,
  },
  EXH: {
    type: AssetType.EXHAUST_FX,
    tab: 'Car accessories',
    label: 'Car Accessories · Exhaust FX',
    creatable: true,
  },
  UGL: {
    type: AssetType.NEON_UNDERGLOW,
    tab: 'Car accessories',
    label: 'Car Accessories · Neon Underglow',
    creatable: true,
  },
  PDC: {
    type: AssetType.PLATE_DECORATION,
    tab: 'Car accessories',
    label: 'Car Accessories · Number Plate Decoration',
    creatable: true,
  },
  DEC: {
    type: AssetType.DECAL,
    tab: 'Car accessories',
    label: 'Car Accessories · Decals',
    creatable: true,
  },
  TRL: {
    type: AssetType.DRIFT_TRAIL,
    tab: 'Car accessories',
    label: 'Car Accessories · Drift Trail',
    creatable: true,
  },
  ENG: {
    type: AssetType.ENGINE_SOUND,
    tab: 'Car accessories',
    label: 'Car Accessories · Engine Sound Pack',
    creatable: true,
  },
  HRN: {
    type: AssetType.HORN_SOUND,
    tab: 'Car accessories',
    label: 'Car Accessories · Horn Sound',
    creatable: true,
  },
  RIM: {
    type: AssetType.RIM,
    tab: 'Car accessories',
    label: 'Car Accessories · Rims',
    creatable: true,
  },
  CAR: {
    type: AssetType.CAR_SKIN,
    tab: 'Cars',
    label: 'Car · Car (themed instance)',
    creatable: true,
  },
  // Car models are references (stats / fitment), not items.
  MDL: {
    type: AssetType.CAR_MODEL,
    tab: 'Cars',
    label: 'Car · Car Model (reference)',
    creatable: false,
  },
  STK: {
    type: AssetType.STICKER,
    tab: 'Stickers',
    label: 'Stickers · Sticker Animated',
    creatable: true,
  },
  // Rename Card packs (Store Catalog #5) are sold only from the Rename entry.
  RNC: {
    type: null,
    tab: 'Utility',
    label: 'Utility · Rename Card',
    creatable: false,
  },
};

export const CREATABLE_PREFIXES = Object.entries(PREFIXES)
  .filter(([, def]) => def.creatable)
  .map(([prefix]) => prefix);

export const prefixOf = (code: string): string => code.slice(0, 3);

export function tabOf(item: Pick<CatalogItem, 'code'>): CatalogTab {
  return PREFIXES[prefixOf(item.code)]?.tab ?? 'Utility';
}

/** A regular id `PREFIX-###` (not a kit `-K#`, nor the -S## / -M## reserved series). */
const REGULAR = /^([A-Z]{3})-(\d{3})$/;

/**
 * Next free id for a prefix: one above the highest regular number used by
 * any item (Draft and Archived included), so an id is never reused.
 */
export function nextItemCode(
  prefix: string,
  items: readonly Pick<CatalogItem, 'code'>[],
): string | null {
  let max = 0;
  for (const { code } of items) {
    const m = REGULAR.exec(code);
    if (m && m[1] === prefix) max = Math.max(max, Number(m[2]));
  }
  return max >= 999 ? null : `${prefix}-${String(max + 1).padStart(3, '0')}`;
}

/** Fixed asset id of a new regular item (M15 rule: 1000 + its number). */
export function newAssetId(code: string): number {
  return 1000 + Number(code.slice(4, 7));
}

/** Kit item asset id (M15 rule: 5000 + car number × 10 + slot number). */
export function kitAssetId(carCode: string, k: number): number {
  return 5000 + Number(carCode.slice(4, 7)) * 10 + k;
}

/** Car Instance & Kit: kit slot → item type + name word (as the seed's kits). */
export const KIT_SLOTS: Readonly<
  Record<KitSlot, { type: AssetType; label: string }>
> = {
  rims: { type: AssetType.RIM, label: 'Rims' },
  underglow: { type: AssetType.NEON_UNDERGLOW, label: 'Neon Underglow' },
  exhaust: { type: AssetType.EXHAUST_FX, label: 'Exhaust FX' },
  engine: { type: AssetType.ENGINE_SOUND, label: 'Engine Sound' },
  horn: { type: AssetType.HORN_SOUND, label: 'Horn' },
  decal: { type: AssetType.DECAL, label: 'Decal' },
  trail: { type: AssetType.DRIFT_TRAIL, label: 'Drift Trail' },
};

/** A new themed car's kit items from the rarity ladder (never sold standalone). */
export function kitItemsFor(
  car: CatalogItem,
  ladder: Readonly<Record<string, readonly KitSlot[]>>,
): CatalogItem[] {
  const slots = ladder[car.rarity ?? ''] ?? [];
  return slots.map((slot, i) => ({
    code: `${car.code}-K${i + 1}`,
    type: KIT_SLOTS[slot].type,
    assetId: kitAssetId(car.code, i + 1),
    name: `${car.name} ${KIT_SLOTS[slot].label}`,
    rarity: car.rarity,
    priceRc: null,
    priceRg: null,
    free: false,
    limited: false,
    hidden: false,
    neverSold: true,
    earnedEdition: false,
    source: 'kit',
    carCode: car.code,
    kitSlot: slot,
    modelCode: null,
    release: null,
    placeholder: true,
    description: `kit — ${car.name}`,
    legacy: null,
  }));
}

/** What ADM-15b may change on an item. */
export type EditScope = 'none' | 'text' | 'all';

/**
 * - Starter items (and the free starter car / character), the Rename Card
 *   packs and kit items: read only (board: "come from the GDD and are
 *   read-only here"; kits ship only with their car).
 * - Other never-sold items (rank, Battle Pass, Daily, VIP, tournament) and
 *   car models: name, description and art only (no price, rarity, lifecycle).
 * - Store items: everything but the id, type and asset id.
 */
export function editScope(item: CatalogItem): EditScope {
  if (
    item.source === 'starter' ||
    item.free ||
    item.source === 'kit' ||
    prefixOf(item.code) === 'RNC'
  ) {
    return 'none';
  }
  if (item.neverSold || item.source !== 'store' || item.hidden) return 'text';
  return 'all';
}

/** Lifecycle the store sees now (stored Draft / Archived win; else by release). */
export function effectiveLifecycle(
  item: CatalogItem,
  releasedAt: Date | null,
  now: Date,
): CatalogLifecycle {
  if (item.lifecycle === 'draft' || item.lifecycle === 'archived') {
    return item.lifecycle;
  }
  if (item.source !== 'store' || item.neverSold) return 'live';
  return releasedAt && releasedAt.getTime() <= now.getTime()
    ? 'live'
    : 'scheduled';
}

/** Short note for the ADM-15 Lifecycle column on items that are not sold. */
export function lifecycleNote(item: CatalogItem): string | null {
  if (/^STK-S\d{2}$/.test(item.code)) return 'Owned by every Captain';
  if (item.source === 'starter' && item.hidden) return 'Hidden starter';
  if (item.source === 'starter' || item.free) return 'Starter';
  if (prefixOf(item.code) === 'RNC') return 'Never on rotating shelves';
  if (item.source === 'kit') return 'Kit item: ships with its car';
  if (item.source === 'model') return 'Car model (reference)';
  if (item.source === 'vip') return 'VIP members only, never sold';
  if (item.neverSold) return 'Never for sale';
  if (item.limited) return 'Limited';
  return null;
}

/**
 * Allowed lifecycle moves (never deleted). Once Live, an item can't go back
 * to Draft / Scheduled (Captains may own it). Archived → Live only through a
 * Re-Drop (Store Design #13, BF33): `relistIssue` checks it.
 */
const MOVES: Readonly<Record<CatalogLifecycle, readonly CatalogLifecycle[]>> = {
  draft: ['draft', 'scheduled', 'live', 'archived'],
  scheduled: ['draft', 'scheduled', 'live', 'archived'],
  live: ['live', 'archived'],
  archived: ['archived', 'live'],
};

export function lifecycleMoveIssue(
  from: CatalogLifecycle,
  to: CatalogLifecycle,
): string | null {
  return MOVES[from].includes(to) ? null : `a ${from} item can't move to ${to}`;
}

/** A Re-Drop row of the `store` config (`store.redrops`). */
export interface RedropRow {
  id: string;
  name: string;
  at: string;
  items: readonly string[];
}

/** One Re-Drop week = the drop window (Store Design #6, #13). */
const REDROP_WEEK_MS = 7 * 86_400_000;

/**
 * BF33 · Store Design #13 (Ashish §56 #3): the Re-Drop that lists `code`:
 * the one open now (its week holds `now`), else the next planned one, else
 * null. `open` = Live is allowed now.
 */
export function redropFor(
  code: string,
  redrops: readonly RedropRow[],
  now: Date,
): { id: string; name: string; at: string; open: boolean } | null {
  const t = now.getTime();
  const listing = redrops
    .filter((r) => r.items.includes(code))
    .map((r) => ({ r, at: Date.parse(r.at) }))
    .filter(({ at }) => t < at + REDROP_WEEK_MS)
    .sort((a, b) => a.at - b.at);
  const open = listing.find(({ at }) => at <= t);
  const pick = open ?? listing[0];
  if (!pick) return null;
  return {
    id: pick.r.id,
    name: pick.r.name,
    at: new Date(pick.at).toISOString(),
    open: Boolean(open),
  };
}

/**
 * BF33 · Store Design #13: "A Re-Drop is the only way an Archived item goes
 * Live again" (never a silent return). Archived → Live is allowed only while
 * a Re-Drop that lists the item (`store.redrops`) is open; any other relist
 * is refused with this message. Null = allowed (or not an Archived → Live
 * move).
 */
export function relistIssue(
  code: string,
  from: CatalogLifecycle,
  to: CatalogLifecycle,
  redrops: readonly RedropRow[],
  now: Date,
): string | null {
  if (from !== 'archived' || to !== 'live') return null;
  const rd = redropFor(code, redrops, now);
  if (rd?.open) return null;
  const base = `An Archived item goes Live again only through a Re-Drop (Store Design #13). ${code}`;
  return rd
    ? `${base} is in Re-Drop ${rd.id} "${rd.name}", which opens ${rd.at}: set it Live once that Re-Drop is open.`
    : `${base} is in no Re-Drop: add it to a Re-Drop in the store config (store.redrops), then set it Live once that Re-Drop is open.`;
}

/** The fields a price sign-off covers (Lobby Config #31; ADM-15c). */
export interface PricePoint {
  priceRc: number | null;
  priceRg: number | null;
  rarity: string | null;
}

export const pricePoint = (item: CatalogItem): PricePoint => ({
  priceRc: item.priceRc,
  priceRg: item.priceRg,
  rarity: item.rarity,
});

export function samePrice(a: PricePoint, b: PricePoint): boolean {
  return (
    a.priceRc === b.priceRc && a.priceRg === b.priceRg && a.rarity === b.rarity
  );
}

/** A price (or rarity) change on a Live item waits for Bilkesh (ADM-15c). */
export function needsSignOff(
  effective: CatalogLifecycle,
  before: PricePoint,
  after: PricePoint,
): boolean {
  return effective === 'live' && !samePrice(before, after);
}

/** Text fields: 1–80 characters, trimmed. */
export function nameIssue(name: unknown): string | null {
  if (typeof name !== 'string' || !name.trim()) return 'a name is required';
  return name.trim().length > 80 ? 'a name is at most 80 characters' : null;
}

/** Every check ADM-15b shows for an item as it would be saved. */
export interface ItemChecks {
  idOk: boolean;
  issues: string[];
  warnings: string[];
  artAttached: boolean;
}

export function checkItem(
  item: CatalogItem,
  opts: { isNew: boolean; idIssue?: string | null },
): ItemChecks {
  const issues: string[] = [];
  const name = nameIssue(item.name);
  if (name) issues.push(name);
  if (opts.idIssue) issues.push(opts.idIssue);
  const price = priceChecks(item);
  issues.push(...price.issues);
  if (item.type === AssetType.CAR_SKIN && opts.isNew && !item.modelCode) {
    issues.push('a themed car needs its car model (MDL-###)');
  }
  if (item.rarity === AssetRarity.UNCOMMON && item.source === 'store') {
    issues.push('Uncommon is reward-only, never sold');
  }
  return {
    idOk: !opts.idIssue,
    issues: [...new Set(issues)],
    warnings: price.warnings,
    // Seed items use their asset id's art in the build; new items name their
    // art. SX-76: an item with neither has no art.
    artAttached: !!item.art || (!opts.isNew && item.assetId != null),
  };
}
