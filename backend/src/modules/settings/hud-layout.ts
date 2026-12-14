import hudLayoutJson from './data/hud-layout.json';

/**
 * SET-06 HUD Layout editor (GDD Settings › Rules #2 / #9 + HUD Layout sheet;
 * UI Screen List SET-06 / HUD-01c), stored in the Captain's settings doc as
 * `hudLayout`. Display and input placement only: it never reaches scoring.
 *
 * BF44 (2026-12-09) stored one layout for every mode: version 1,
 * `{ version, updatedAt, items }`.
 * BF54 (GDD 2026-12-12 (b), Saved data #1 / #4–6): one layout PER MODE,
 * version 2, `{ version: 2, updatedAt, modes: { duel · elimination ·
 * driftClub · training · royalChase · dhc: { mirror, items } } }`. Drift Club
 * adds the EXIT CAR (`exitCar`, item #10). A version 1 layout is copied to
 * every mode once (`hudLayoutV1ToV2`), then saved as version 2.
 *
 * `data/hud-layout.json` holds the item ids, each item's smallest size and
 * its default spot (canvas 7 HudLayout-Master = canvas 2 HUD-Chrome-Master):
 * the item's centre from its nearest corner in 1920×1080 reference px. Its
 * `v2` block lists the ids each mode has (LAYOUT PER MODE table) and the
 * spots a mode places differently (Drift Club standings, HUD-Club-Master).
 * The JSON is shared with the BF44 and BF54 migrations.
 */

/** The version 1 items (BF44): every mode shared one layout. */
export const HUD_V1_ITEM_IDS = [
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

/** Every movable item (HUD Layout sheet › Movable items #1–10). */
export const HUD_ITEM_IDS = [...HUD_V1_ITEM_IDS, 'exitCar'] as const;
export type HudItemId = (typeof HUD_ITEM_IDS)[number];

/** The 6 mode keys (LAYOUT PER MODE); DHC Mini and Long share `dhc`. */
export const HUD_MODES = [
  'duel',
  'elimination',
  'driftClub',
  'training',
  'royalChase',
  'dhc',
] as const;
export type HudMode = (typeof HUD_MODES)[number];

export const HUD_ANCHORS = ['TL', 'TR', 'BL', 'BR'] as const;
export type HudAnchor = (typeof HUD_ANCHORS)[number];

export const HUD_LAYOUT_V1 = 1;
export const HUD_LAYOUT_V2 = 2;

/** Saved data rules (HUD Layout sheet › Saved data #2–3, #6). */
export const HUD_LIMITS = {
  /** Version 1: the 9 ids once each. */
  maxItems: HUD_V1_ITEM_IDS.length,
  /** Version 2: at most 9 items per mode (Drift Club with tap buttons). */
  maxItemsPerMode: hudLayoutJson.v2.maxItemsPerMode,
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

/** One mode's layout: `mirror` = MIRROR on (left-handed); items as shown. */
export type HudModeLayout = {
  mirror: boolean;
  items: HudLayoutItem[];
};

/** A mode not listed (or an id missing from its items) = that mode's default. */
export type HudLayoutModes = Partial<Record<HudMode, HudModeLayout>>;

/** Stored: version 2 has `modes`; a version 1 doc still has `items`. */
export type HudLayout = {
  version: number;
  updatedAt: Date;
  items?: HudLayoutItem[];
  modes?: HudLayoutModes;
};

/** API shape: always version 2, `updatedAt` as an ISO string. */
export type HudLayoutView = {
  version: number;
  updatedAt: string;
  modes: HudLayoutModes;
};

type Spot = { anchor: HudAnchor; x: number; y: number };

type JsonItem = {
  id: string;
  minScale: number;
  default: { anchor: string; x: number; y: number } | null;
};

const ITEMS: JsonItem[] = [...hudLayoutJson.items, ...hudLayoutJson.v2.items];

type JsonMode = {
  ids: string[];
  defaults?: Record<string, { anchor: string; x: number; y: number }>;
};
const MODES = hudLayoutJson.v2.modes as Record<HudMode, JsonMode>;

/** Smallest size per item (HUD Layout sheet › Movable items). */
export const HUD_MIN_SCALE: Record<HudItemId, number> = Object.fromEntries(
  ITEMS.map((i) => [i.id, i.minScale]),
) as Record<HudItemId, number>;

/** The designed default spot per item (null = an item without a board). */
export const HUD_DEFAULT_SPOT: Record<HudItemId, Spot | null> =
  Object.fromEntries(
    ITEMS.map((i) => [i.id, i.default as Spot | null]),
  ) as Record<HudItemId, Spot | null>;

/** The ids each mode has (LAYOUT PER MODE), both steering choices listed. */
export const HUD_MODE_ITEMS: Record<HudMode, readonly HudItemId[]> =
  Object.fromEntries(
    HUD_MODES.map((m) => [m, MODES[m].ids as HudItemId[]]),
  ) as unknown as Record<HudMode, readonly HudItemId[]>;

/** A mode's default spot for an item (Drift Club standings sit on the left). */
export function hudModeDefaultSpot(mode: HudMode, id: HudItemId): Spot | null {
  const own = MODES[mode].defaults?.[id] as Spot | undefined;
  return own ?? HUD_DEFAULT_SPOT[id] ?? null;
}

export function hudModeHas(mode: HudMode, id: string): boolean {
  return (HUD_MODE_ITEMS[mode] as readonly string[]).includes(id);
}

const PAIR = ['steerLeft', 'steerRight'] as const;
const isPair = (id: string) => (PAIR as readonly string[]).includes(id);

/**
 * The checks class-validator cannot make on one version 1 item: no id twice,
 * no EXIT CAR (version 2 only), and the gauge / standings never under 100 %
 * (their text stays 25 px or more). Empty = valid. The whole layout is
 * refused when anything is listed.
 */
export function hudLayoutProblems(items: readonly HudLayoutItem[]): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) problems.push(`${item.id} is listed twice`);
    seen.add(item.id);
    if (!(HUD_V1_ITEM_IDS as readonly string[]).includes(item.id))
      problems.push(`${item.id} is not in version 1`);
    const min = HUD_MIN_SCALE[item.id];
    if (min !== undefined && item.scale < min - 1e-9)
      problems.push(`${item.id} scale must be at least ${min}`);
  }
  return problems;
}

/**
 * Validation #6 for one mode's items: only the ids that mode has (standings
 * only in elimination / driftClub / royalChase / dhc; no minimap or speedGauge
 * in training; exitCar only in driftClub), each once; steerLeft + steerRight
 * together or steerWheel, never both (one steering choice per mode, user
 * 2026-12-12); at most 9; the gauge / standings never under 100 %.
 */
export function hudModeProblems(
  mode: HudMode,
  items: readonly HudLayoutItem[],
): string[] {
  const problems: string[] = [];
  if (items.length > HUD_LIMITS.maxItemsPerMode)
    problems.push(`at most ${HUD_LIMITS.maxItemsPerMode} items`);
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) problems.push(`${item.id} is listed twice`);
    seen.add(item.id);
    if (!hudModeHas(mode, item.id))
      problems.push(`${item.id} is not in ${mode}`);
    const min = HUD_MIN_SCALE[item.id];
    if (min !== undefined && item.scale < min - 1e-9)
      problems.push(`${item.id} scale must be at least ${min}`);
  }
  const pair = PAIR.filter((id) => seen.has(id)).length;
  if (pair === 1) problems.push('steerLeft and steerRight go together');
  if (pair > 0 && seen.has('steerWheel'))
    problems.push('steerWheel or steerLeft + steerRight, not both');
  return problems;
}

/** MIRROR (Editor rule 6): left ↔ right around the screen centre; offsets stay. */
export function mirrorAnchor(anchor: HudAnchor): HudAnchor {
  return ({ TL: 'TR', TR: 'TL', BL: 'BR', BR: 'BL' } as const)[anchor];
}

const isLeft = (a: string) => a === 'TL' || a === 'BL';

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
 * The BF44 designed layout (version 1 items), optionally mirrored: every item
 * with a default spot at 100 % size and opacity. Used by the BF44 migration
 * for left-handed Captains.
 */
export function defaultHudItems(mirror = false): HudLayoutItem[] {
  return HUD_V1_ITEM_IDS.flatMap((id) => {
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

const sameSpot = (a: Spot, b: Spot | null) =>
  !!b &&
  a.anchor === b.anchor &&
  Math.abs(a.x - b.x) < 0.26 &&
  Math.abs(a.y - b.y) < 0.26;

/**
 * Saved data #5 (Migration): a version 1 layout (one for every mode) copied to
 * every mode once.
 * - Each mode keeps only the ids it has, and only the Captain's steering
 *   choice (`wheel`): the pair or the wheel (one choice per mode, user
 *   2026-12-12). A lone steer arrow is dropped (it uses its default).
 * - `mirror` = the gas on the left, as the BF44 editor read it; the items stay
 *   as they were shown.
 * - EXIT CAR starts at its default (not listed).
 * - Version 1 Standings rule: "until moved, each mode keeps its own default
 *   spot". A standings item still on its version 1 default spot (or its
 *   mirror) gets Drift Club's own default spot there; its size and opacity are
 *   copied.
 */
export function hudLayoutV1ToV2(
  items: readonly HudLayoutItem[],
  wheel: boolean,
): HudLayoutModes {
  const gas = items.find((i) => i.id === 'gas');
  const mirror = !!gas && isLeft(gas.anchor);
  const v1Standings = HUD_DEFAULT_SPOT.standings;
  const modes: HudLayoutModes = {};
  for (const mode of HUD_MODES) {
    let list = items
      .filter((i) => hudModeHas(mode, i.id) && i.id !== 'exitCar')
      .filter((i) => (wheel ? !isPair(i.id) : i.id !== 'steerWheel'))
      .map((i) => ({ ...i }));
    if (list.filter((i) => isPair(i.id)).length === 1)
      list = list.filter((i) => !isPair(i.id));
    const own = hudModeDefaultSpot(mode, 'standings');
    const st = list.find((i) => i.id === 'standings');
    if (st && own && v1Standings && own !== v1Standings) {
      const home = mirror
        ? { ...v1Standings, anchor: mirrorAnchor(v1Standings.anchor) }
        : v1Standings;
      if (sameSpot(st, home)) {
        st.anchor = mirror ? mirrorAnchor(own.anchor) : own.anchor;
        st.x = own.x;
        st.y = own.y;
      }
    }
    modes[mode] = { mirror, items: list };
  }
  return modes;
}

const copyItem = (i: HudLayoutItem): HudLayoutItem => ({
  id: i.id,
  anchor: i.anchor,
  x: i.x,
  y: i.y,
  scale: i.scale,
  opacity: i.opacity,
});

/** Only the 6 mode keys, each `{ mirror, items }`. */
function copyModes(modes: HudLayoutModes | null | undefined): HudLayoutModes {
  const out: HudLayoutModes = {};
  for (const mode of HUD_MODES) {
    const m = modes?.[mode];
    if (!m || !Array.isArray(m.items)) continue;
    out[mode] = { mirror: !!m.mirror, items: m.items.map(copyItem) };
  }
  return out;
}

/**
 * Stored → API (always version 2). A doc without a layout reads as null (=
 * every mode Default). A version 1 doc not migrated yet is copied to every
 * mode on the way out (`wheel` = the Captain's steering choice).
 */
export function toHudLayoutView(
  stored: Partial<HudLayout> | null | undefined,
  wheel = false,
): HudLayoutView | null {
  if (!stored || !stored.updatedAt) return null;
  const updatedAt = new Date(stored.updatedAt).toISOString();
  if ((stored.version ?? HUD_LAYOUT_V1) >= HUD_LAYOUT_V2) {
    if (!stored.modes || typeof stored.modes !== 'object') return null;
    return {
      version: HUD_LAYOUT_V2,
      updatedAt,
      modes: copyModes(stored.modes),
    };
  }
  if (!Array.isArray(stored.items)) return null;
  return {
    version: HUD_LAYOUT_V2,
    updatedAt,
    modes: hudLayoutV1ToV2(stored.items.map(copyItem), wheel),
  };
}
