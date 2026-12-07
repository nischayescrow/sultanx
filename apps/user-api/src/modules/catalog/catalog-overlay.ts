import {
  CATALOG,
  CATALOG_BY_CODE,
  CATALOG_BY_REF,
  SEED_ITEMS,
  type CatalogItem,
  type CatalogLifecycle,
} from './catalog.data';

/**
 * M26c · live item catalog (Store Catalog #11, Lobby Config #31, Server &
 * Backend #11). The catalog is the GDD seed (`catalog.items.json`) plus what
 * live ops changed in admin (ADM-15 / 15b), stored in `catalog_items`:
 *
 * - a **seed item** row holds only the fields live ops changed (`fields`),
 *   plus its lifecycle / release; every other field still follows the seed,
 *   so a later GDD build of an untouched field still applies;
 * - a **new item** row (`created`) holds the whole item.
 *
 * `applyCatalogOverlay` rebuilds `CATALOG.items`, `CATALOG_BY_CODE` and
 * `CATALOG_BY_REF` **in place**, keeping one object per item id, so every
 * module that reads the catalog synchronously (store, inventory, grants)
 * sees the change at once; listeners rebuild derived lists (store items).
 * Rows are never deleted (IDs are permanent and never reused).
 */
export interface CatalogOverlayRow {
  code: string;
  /** An item live ops added (not in the GDD seed): `fields` is the whole item. */
  created: boolean;
  fields: Partial<CatalogItem>;
  lifecycle: CatalogLifecycle | null;
  releaseAt: Date | string | null;
}

/** Fields live ops may change on a GDD seed item (ADM-15b). */
export const SEED_EDITABLE_FIELDS = [
  'name',
  'description',
  'rarity',
  'priceRc',
  'priceRg',
  'limited',
  'art',
] as const satisfies readonly (keyof CatalogItem)[];

export type SeedEditableField = (typeof SEED_EDITABLE_FIELDS)[number];

const SEED_EDITABLE = new Set<string>(SEED_EDITABLE_FIELDS);

const SEED_BY_CODE: ReadonlyMap<string, Readonly<CatalogItem>> = new Map(
  SEED_ITEMS.map((item) => [item.code, item]),
);

/** One object per item id for the life of the process (seed objects are CATALOG.items' own). */
const OBJECTS = new Map<string, CatalogItem>(
  CATALOG.items.map((item) => [item.code, item]),
);

const listeners = new Set<() => void>();

/** Called after every overlay apply (rebuild derived lists). Returns an unsubscribe. */
export function onCatalogChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function seedItem(code: string): Readonly<CatalogItem> | undefined {
  return SEED_BY_CODE.get(code);
}

function iso(at: Date | string | null): string | null {
  if (at === null || at === undefined) return null;
  const d = at instanceof Date ? at : new Date(at);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Replaces every own field of `target` with a deep copy of `source`. */
function resetTo(target: CatalogItem, source: Readonly<CatalogItem>): void {
  for (const key of Object.keys(target)) {
    delete (target as unknown as Record<string, unknown>)[key];
  }
  Object.assign(target, structuredClone(source));
}

/**
 * Rebuilds the live catalog from the seed and the overlay rows. Safe to call
 * any number of times; `applyCatalogOverlay([])` restores the plain seed.
 */
export function applyCatalogOverlay(rows: readonly CatalogOverlayRow[]): void {
  const rowByCode = new Map(rows.map((row) => [row.code, row]));
  const next: CatalogItem[] = [];

  for (const seed of SEED_ITEMS) {
    const obj = OBJECTS.get(seed.code)!;
    resetTo(obj, seed);
    const row = rowByCode.get(seed.code);
    if (row && !row.created) {
      for (const [key, value] of Object.entries(row.fields ?? {})) {
        if (SEED_EDITABLE.has(key)) {
          (obj as unknown as Record<string, unknown>)[key] = value;
        }
      }
      if (row.lifecycle) obj.lifecycle = row.lifecycle;
      const at = iso(row.releaseAt);
      if (at) obj.releaseAt = at;
    }
    next.push(obj);
  }

  for (const row of rows) {
    if (!row.created || SEED_BY_CODE.has(row.code)) continue;
    let obj = OBJECTS.get(row.code);
    if (!obj) {
      obj = {} as CatalogItem;
      OBJECTS.set(row.code, obj);
    }
    resetTo(obj, { ...(row.fields as CatalogItem), code: row.code });
    obj.lifecycle = row.lifecycle ?? 'draft';
    obj.releaseAt = iso(row.releaseAt);
    next.push(obj);
  }

  const items = CATALOG.items;
  items.length = 0;
  items.push(...next);

  const byCode = CATALOG_BY_CODE as Map<string, CatalogItem>;
  byCode.clear();
  for (const item of items) byCode.set(item.code, item);

  const byRef = CATALOG_BY_REF as Map<string, CatalogItem>;
  byRef.clear();
  for (const item of items) {
    if (item.type && item.assetId !== null && item.assetId !== undefined) {
      byRef.set(`${item.type}:${item.assetId}`, item);
    }
  }

  for (const listener of listeners) listener();
}
