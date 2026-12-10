import hudLayoutJson from './data/hud-layout.json';

/**
 * BF44 · SET-06 HUD Layout editor (GDD Settings › Rules #2 / #9 + HUD Layout
 * sheet; UI Screen List SET-06 / HUD-01c). One layout for every mode HUD,
 * stored in the Captain's settings doc as `hudLayout`. Display and input
 * placement only: it never reaches scoring.
 *
 * `data/hud-layout.json` holds the 9 item ids, each item's smallest size and
 * its default spot (canvas 7 HudLayout-Master = canvas 2 HUD-Chrome-Master,
 * 2026-12-09): the item's centre from its nearest corner in 1920×1080
 * reference px. The steering wheel (GDD 2026-12-10b, board HUD-01d) is a
 * 280 px circle 100 px from the left and 60 px from the bottom. The JSON is
 * shared with the BF44 migration.
 */
export const HUD_ITEM_IDS = [
  'steerLeft',
  'steerRight',
  'steerWheel',
  'gas',
  'brake',
  'handbrake',
  'minimap',
  'speedGauge',
  'standings',
] as const;
export type HudItemId = (typeof HUD_ITEM_IDS)[number];

export const HUD_ANCHORS = ['TL', 'TR', 'BL', 'BR'] as const;
export type HudAnchor = (typeof HUD_ANCHORS)[number];

/** Saved data rules (HUD Layout sheet › Saved data #2–3). */
export const HUD_LIMITS = {
  maxItems: HUD_ITEM_IDS.length,
  x: { min: 0, max: 1920 },
  y: { min: 0, max: 1080 },
  /** 0.85 only for items without text; the gauge and standings stop at 1.00. */
  scale: { min: 0.85, max: 1.3 },
  opacity: { min: 0.4, max: 1 },
} as const;

export type HudLayoutItem = {
  id: HudItemId;
  anchor: HudAnchor;
  x: number;
  y: number;
  scale: number;
  opacity: number;
};

export type HudLayout = {
  version: number;
  updatedAt: Date;
  items: HudLayoutItem[];
};

/** API shape: `updatedAt` as an ISO string. */
export type HudLayoutView = {
  version: number;
  updatedAt: string;
  items: HudLayoutItem[];
};

type JsonItem = {
  id: string;
  minScale: number;
  default: { anchor: string; x: number; y: number } | null;
};

const ITEMS: JsonItem[] = hudLayoutJson.items;

export const HUD_LAYOUT_VERSION = hudLayoutJson.version;

/** Smallest size per item (HUD Layout sheet › Movable items). */
export const HUD_MIN_SCALE: Record<HudItemId, number> = Object.fromEntries(
  ITEMS.map((i) => [i.id, i.minScale]),
) as Record<HudItemId, number>;

/** The designed default spot per item (null = an item without a board). */
export const HUD_DEFAULT_SPOT: Record<
  HudItemId,
  { anchor: HudAnchor; x: number; y: number } | null
> = Object.fromEntries(
  ITEMS.map((i) => [i.id, i.default as HudLayoutItem | null]),
) as Record<HudItemId, { anchor: HudAnchor; x: number; y: number } | null>;

/**
 * The checks class-validator cannot make on one item: no id twice, and the
 * gauge / standings never under 100 % (their text stays 25 px or more).
 * Empty = valid. The whole layout is refused when anything is listed.
 */
export function hudLayoutProblems(items: readonly HudLayoutItem[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) problems.push(`${item.id} is listed twice`);
    seen.add(item.id);
    const min = HUD_MIN_SCALE[item.id];
    if (min !== undefined && item.scale < min - 1e-9)
      problems.push(`${item.id} scale must be at least ${min}`);
  }
  return problems;
}

/** MIRROR (Editor rule 6): left ↔ right around the screen centre; offsets stay. */
export function mirrorAnchor(anchor: HudAnchor): HudAnchor {
  return ({ TL: 'TR', TR: 'TL', BL: 'BR', BR: 'BL' } as const)[anchor];
}

/**
 * MIRROR keeps the steer pair reading "< >" (HUD Layout rule 6, Ashish
 * 2026-12-09 FINAL): the pair moves to the other side as one block, each arrow
 * taking its partner's flipped spot.
 */
const STEER_PARTNER: Partial<Record<HudItemId, HudItemId>> = {
  steerLeft: 'steerRight',
  steerRight: 'steerLeft',
};

/**
 * The designed layout, optionally mirrored: every item with a default spot at
 * 100 % size and opacity. Used by the BF44 migration for left-handed Captains.
 */
export function defaultHudItems(mirror = false): HudLayoutItem[] {
  return HUD_ITEM_IDS.flatMap((id) => {
    const spot = HUD_DEFAULT_SPOT[(mirror && STEER_PARTNER[id]) || id];
    if (!spot) return [];
    return [
      {
        id,
        anchor: mirror ? mirrorAnchor(spot.anchor) : spot.anchor,
        x: spot.x,
        y: spot.y,
        scale: 1,
        opacity: 1,
      },
    ];
  });
}

/** Stored → API. A doc without a layout reads as null (= Default). */
export function toHudLayoutView(
  stored: Partial<HudLayout> | null | undefined,
): HudLayoutView | null {
  if (!stored || !Array.isArray(stored.items) || !stored.updatedAt) return null;
  return {
    version: stored.version ?? HUD_LAYOUT_VERSION,
    updatedAt: new Date(stored.updatedAt).toISOString(),
    items: stored.items.map((i) => ({
      id: i.id,
      anchor: i.anchor,
      x: i.x,
      y: i.y,
      scale: i.scale,
      opacity: i.opacity,
    })),
  };
}
