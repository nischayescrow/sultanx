import type { PlateTiersConfig } from '../config/keys/plate-tiers.schema';
import type { PlatesConfig } from '../config/keys/plates.schema';
import {
  plateTag,
  splitPlate,
  type PlateTag,
} from '../player-inventory/plate-tier';
import type { PlateIdView } from './plate-id';

/** Number Plate Economy #21: every plate ID sits in exactly one segment. */
export type PlateSegment = 'direct' | 'edition' | 'crown';

export type ShopClass =
  'Standard' | 'Classic' | 'Pattern' | 'Short' | 'Heritage' | 'Prestige';

export const SHOP_CLASSES: readonly ShopClass[] = [
  'Standard',
  'Classic',
  'Pattern',
  'Short',
  'Heritage',
  'Prestige',
];

export type PlateRarity = 'common' | 'rare' | 'epic' | 'legendary' | 'royal';

/** Plate Tiers sheet · Rarity seal. */
const SEAL: Record<ShopClass, PlateRarity> = {
  Standard: 'common',
  Classic: 'common',
  Pattern: 'rare',
  Short: 'rare',
  Heritage: 'epic',
  Prestige: 'legendary',
};

const UP: Record<PlateRarity, PlateRarity> = {
  common: 'rare',
  rare: 'epic',
  epic: 'legendary',
  // Code A "one step up" stops at Legendary: Royal is the Crown seal (Ashish Q).
  legendary: 'legendary',
  royal: 'royal',
};

export const isShopClass = (t: PlateTag | null): t is ShopClass =>
  t !== null && (SHOP_CLASSES as readonly string[]).includes(t);

/** The plate's class: a number takes its highest class (Plate Tiers sheet). */
export function classOf(
  p: PlateIdView,
  tiers: PlateTiersConfig,
): PlateTag | null {
  return plateTag(p.display, tiers);
}

/** Default segment (#21): Crown = the Crown list; everything else Direct buy. */
export function defaultSegment(tag: PlateTag | null): PlateSegment {
  return tag === 'Crown' ? 'crown' : 'direct';
}

export function rarityOf(p: PlateIdView, tag: PlateTag | null): PlateRarity {
  if (tag === 'Crown') return 'royal';
  if (!isShopClass(tag)) return 'common';
  const seal = SEAL[tag];
  return p.code === 'A' ? UP[seal] : seal;
}

/**
 * The rarity seal of an owned plate from its display (Garage, Maulik §36 4b):
 * the class from the Plate Tiers sheet, code A one step up, Crown = Royal.
 * An Edition copy ("A 007 · #23/100") takes its plate's class; the shared
 * default plate is Common.
 */
export function rarityOfDisplay(
  display: string | null | undefined,
  tiers: PlateTiersConfig,
  opts: { isDefault?: boolean } = {},
): PlateRarity {
  const plate = (display ?? '').split('·')[0].trim();
  const tag = plateTag(plate, tiers, opts);
  return rarityOf({ code: splitPlate(plate).code } as PlateIdView, tag);
}

export interface PlatePrice {
  rc: number;
  /** RC ÷ the admin rate, rounded up (#22); never an RG→RC exchange. */
  rg: number;
}

/**
 * Direct-buy price by class, never by demand (#8): code A doubles the class
 * price (cap 5,000 RC). Null for anything the shop does not sell.
 */
export function shopPrice(
  p: PlateIdView,
  tag: PlateTag | null,
  cfg: PlatesConfig,
): PlatePrice | null {
  if (!isShopClass(tag)) return null;
  const base = cfg.prices[tag];
  const rc =
    p.code === 'A'
      ? Math.min(cfg.code_a.cap, base * cfg.code_a.multiplier)
      : base;
  return { rc, rg: Math.ceil(rc / cfg.rg_rate) };
}

/** Edition price ladder (#26): the step a copy falls on. */
export interface LadderStep {
  copies: number;
  price: number;
}

export interface LadderPosition {
  /** 0-based step index, or -1 when sold out. */
  step: number;
  price: number | null;
  /** Copies sold before this step starts. */
  stepStart: number;
  /** Copies sold when this step ends (exclusive bound for the next sale). */
  stepEnd: number;
  /** Copies left at this price. */
  leftAtPrice: number;
}

export function ladderAt(
  ladder: readonly LadderStep[],
  sold: number,
  copies: number,
): LadderPosition {
  let start = 0;
  for (let i = 0; i < ladder.length; i++) {
    const end = Math.min(copies, start + ladder[i].copies);
    if (sold < end) {
      return {
        step: i,
        price: ladder[i].price,
        stepStart: start,
        stepEnd: end,
        leftAtPrice: end - sold,
      };
    }
    start = end;
  }
  return {
    step: -1,
    price: null,
    stepStart: copies,
    stepEnd: copies,
    leftAtPrice: 0,
  };
}

const GST_OFFSET_MS = 4 * 3600_000;

/**
 * The Drop Day window that starts on or after `from` (#23: Sunday 8 PM GST,
 * 72 h by default).
 */
export function nextDropWindow(
  from: Date,
  cfg: PlatesConfig['drop_day'],
): { startsAt: Date; endsAt: Date } {
  const gst = new Date(from.getTime() + GST_OFFSET_MS);
  const day = new Date(
    Date.UTC(gst.getUTCFullYear(), gst.getUTCMonth(), gst.getUTCDate()),
  );
  let add = (cfg.weekday - day.getUTCDay() + 7) % 7;
  let start = day.getTime() + add * 86_400_000 + cfg.hour_gst * 3600_000;
  if (start - GST_OFFSET_MS < from.getTime()) {
    add = 7;
    start += add * 86_400_000;
  }
  const startsAt = new Date(start - GST_OFFSET_MS);
  return {
    startsAt,
    endsAt: new Date(startsAt.getTime() + cfg.window_hours * 3600_000),
  };
}

/**
 * True when [startsAt, endsAt) covers a Thursday 8 PM GST car drop (#23:
 * Plate Drop Day never overlaps it).
 */
export function overlapsCarDrop(startsAt: Date, endsAt: Date): boolean {
  const thu = nextDropWindow(new Date(startsAt.getTime() - 1), {
    weekday: 4,
    hour_gst: 20,
    window_hours: 1,
  }).startsAt;
  return thu.getTime() < endsAt.getTime();
}
