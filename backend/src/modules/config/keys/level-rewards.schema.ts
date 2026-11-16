import * as z from 'zod';

/** Reward categories of the Level table (GDD Level Rewards › Levels). */
export const LEVEL_REWARD_CATEGORIES = [
  'drift_trail',
  'decals',
  'name_frame',
  'car',
  'player_title',
  'number_plate_decoration',
  'photo_frame',
  'exhaust_fx',
  'rename_card',
  'photo',
  'engine_sound_pack',
  'horn_sound',
  'sticker_animated',
] as const;

/**
 * Categories cut from the game by the GDD of 2026-11-16 (Categories:
 * Post-Match Stamps, Character Emotes and Companions are removed). Stored
 * config written before that still names them; `upgradeStoredLevelRewards`
 * maps those rows to the current GDD row.
 */
export const REMOVED_LEVEL_CATEGORIES = {
  post_match_stamp: 'STP',
  character_emote: 'EMO',
  companion: 'CMP',
} as const;
export type LevelRewardCategory = (typeof LEVEL_REWARD_CATEGORIES)[number];

/** Item ID prefix per category (Asset Catalog › Categories › ID Prefixes). */
export const LEVEL_CATEGORY_PREFIX: Record<LevelRewardCategory, string> = {
  drift_trail: 'TRL',
  decals: 'DEC',
  name_frame: 'NFR',
  car: 'CAR',
  player_title: 'TTL',
  number_plate_decoration: 'PDC',
  photo_frame: 'PFR',
  exhaust_fx: 'EXH',
  rename_card: 'RNC',
  photo: 'PHO',
  engine_sound_pack: 'ENG',
  horn_sound: 'HRN',
  sticker_animated: 'STK',
};

/** Consumables stack in inventory instead of being owned once (Categories C42). */
export const LEVEL_CONSUMABLE_CATEGORIES: ReadonlySet<LevelRewardCategory> =
  new Set(['rename_card']);

export const LEVEL_REWARD_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'legendary',
  'royal',
  /** L12 Rename Card: a Utility item with no rarity (R6). */
  'utility',
] as const;
export type LevelRewardRarity = (typeof LEVEL_REWARD_RARITIES)[number];

type GddLevelRow = [
  rarity: LevelRewardRarity,
  category: LevelRewardCategory,
  milestone: string | null,
];

/**
 * GDD Level Rewards › Levels, L1–L50 (reviewed 2026-11-13: stamps, emotes and
 * the companion became Decals, a Sticker and a Royal Drift Trail). A
 * milestone starting with ★ is a starred level. Category, rarity, set,
 * milestone and anchor are GDD values: config can only change the item.
 */
const GDD_LEVELS: readonly GddLevelRow[] = [
  ['common', 'decals', 'First social reward'],
  ['common', 'drift_trail', null],
  ['common', 'decals', null],
  ['common', 'name_frame', null],
  ['common', 'car', '★ Set 1 car'],
  ['uncommon', 'player_title', null],
  ['common', 'number_plate_decoration', null],
  ['uncommon', 'photo_frame', null],
  ['uncommon', 'sticker_animated', null],
  ['rare', 'exhaust_fx', '★ Set 1 flex'],
  ['rare', 'car', 'Set 2 car'],
  ['utility', 'rename_card', null],
  ['uncommon', 'name_frame', null],
  ['uncommon', 'photo', null],
  ['rare', 'drift_trail', '★ Milestone'],
  ['uncommon', 'player_title', null],
  ['uncommon', 'decals', null],
  ['rare', 'photo_frame', null],
  ['uncommon', 'number_plate_decoration', null],
  ['epic', 'engine_sound_pack', '★ Set 2 flex'],
  ['epic', 'car', 'Set 3 car'],
  ['rare', 'name_frame', null],
  ['epic', 'decals', null],
  ['rare', 'decals', null],
  ['epic', 'drift_trail', '★ Milestone'],
  ['epic', 'horn_sound', null],
  ['rare', 'number_plate_decoration', null],
  ['rare', 'player_title', null],
  ['rare', 'sticker_animated', null],
  ['epic', 'decals', '★ Set 3 flex'],
  ['legendary', 'car', 'Set 4 car'],
  ['epic', 'photo_frame', null],
  ['epic', 'drift_trail', null],
  ['rare', 'player_title', null],
  ['legendary', 'name_frame', '★ Milestone'],
  ['epic', 'number_plate_decoration', null],
  ['rare', 'photo', null],
  ['epic', 'sticker_animated', null],
  ['epic', 'decals', null],
  ['legendary', 'decals', '★ Set 4 flex'],
  ['epic', 'photo_frame', null],
  ['legendary', 'player_title', null],
  ['legendary', 'number_plate_decoration', null],
  ['epic', 'sticker_animated', null],
  ['royal', 'drift_trail', '★ Royal Drift Trail (level-exclusive)'],
  ['legendary', 'decals', null],
  ['epic', 'photo', null],
  ['legendary', 'decals', null],
  ['legendary', 'name_frame', null],
  ['royal', 'car', '★ Grand finale — Set 5 Royal car'],
];

/** Anchor levels (Levels sheet): L1, L5, L10 and every 5 after. */
function isAnchor(level: number): boolean {
  return level === 1 || level % 5 === 0;
}

/**
 * Clearly marked stand-in until the GDD names the item (Level Rewards Open
 * Items #1 item IDs, #2 set car models): `<PREFIX>-TBD-L<NN>`. A level with a
 * placeholder grants nothing to inventory; the grant row stays
 * `pending_catalog` for the catalog backfill.
 */
export function levelPlaceholderId(
  category: LevelRewardCategory,
  level: number,
): string {
  return `${LEVEL_CATEGORY_PREFIX[category]}-TBD-L${String(level).padStart(2, '0')}`;
}

/** Item IDs the GDD has already named (Categories C42: Rename Card at L12). */
const GDD_ITEM_IDS: Readonly<Record<number, string>> = { 12: 'RNC-001' };

export type LevelRewardRow = {
  level: number;
  /** Themed set / chapter 1–5 (sets of 10). */
  set: number;
  category: LevelRewardCategory;
  rarity: LevelRewardRarity;
  /** GDD milestone text without the ★, or null. */
  milestone: string | null;
  /** ★ level in the GDD table. */
  star: boolean;
  anchor: boolean;
  /** Item granted at this level (PREFIX-###), or a placeholder. */
  item_id: string;
  placeholder: boolean;
};

/** The GDD columns of every level, with the default item of each. */
export const LEVEL_GDD_ROWS: readonly LevelRewardRow[] = GDD_LEVELS.map(
  ([rarity, category, milestone], i) => {
    const level = i + 1;
    const itemId = GDD_ITEM_IDS[level];
    return {
      level,
      set: Math.floor(i / 10) + 1,
      category,
      rarity,
      milestone: milestone ? milestone.replace(/^★\s*/, '') : null,
      star: milestone?.startsWith('★') ?? false,
      anchor: isAnchor(level),
      item_id: itemId ?? levelPlaceholderId(category, level),
      placeholder: !itemId,
    };
  },
);

const GDD_FIELDS = [
  'set',
  'category',
  'rarity',
  'milestone',
  'star',
  'anchor',
] as const;

const levelRow = z.strictObject({
  level: z.number().int().min(1).max(50),
  set: z.number().int().min(1).max(5),
  category: z.enum(LEVEL_REWARD_CATEGORIES),
  rarity: z.enum(LEVEL_REWARD_RARITIES),
  milestone: z.string().max(80).nullable(),
  star: z.boolean(),
  anchor: z.boolean(),
  item_id: z.string().min(1).max(32),
  placeholder: z.boolean(),
});

/**
 * `level_rewards` key (M08, ADM-49): one reward per Player Level, L1–L50
 * (GDD Level Rewards R1–R14). Only `item_id` / `placeholder` are config;
 * every other column must match the GDD row. Item IDs use the category's
 * prefix, are never used by two levels, and categories are never currency,
 * so a level-up can only credit RC through `economy.level_up_rc`.
 */
export const levelRewardsSchema = z.strictObject({
  levels: z
    .array(levelRow)
    .length(50)
    .superRefine((rows, ctx) => {
      const seen = new Map<string, number>();
      rows.forEach((row, i) => {
        const gdd = LEVEL_GDD_ROWS[i];
        if (row.level !== i + 1) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'level'],
            message: `row ${i + 1} must be level ${i + 1}`,
          });
          return;
        }
        for (const field of GDD_FIELDS) {
          if (row[field] !== gdd[field]) {
            ctx.addIssue({
              code: 'custom',
              path: [i, field],
              message: `L${row.level} ${field} is a GDD value (${String(gdd[field])}); change it in the GDD`,
            });
          }
        }
        const prefix = LEVEL_CATEGORY_PREFIX[gdd.category];
        if (row.placeholder) {
          const expected = levelPlaceholderId(gdd.category, row.level);
          if (row.item_id !== expected) {
            ctx.addIssue({
              code: 'custom',
              path: [i, 'item_id'],
              message: `L${row.level} placeholder must be ${expected}`,
            });
          }
          return;
        }
        if (!new RegExp(`^${prefix}-\\d{3}$`).test(row.item_id)) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'item_id'],
            message: `L${row.level} item must be ${prefix}-### (${gdd.category})`,
          });
          return;
        }
        const other = seen.get(row.item_id);
        if (other !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [i, 'item_id'],
            message: `${row.item_id} is already the L${other} reward`,
          });
        }
        seen.set(row.item_id, row.level);
      });
    }),
});

export type LevelRewardsConfig = z.infer<typeof levelRewardsSchema>;

export const LEVEL_REWARDS_DEFAULTS: LevelRewardsConfig = {
  levels: LEVEL_GDD_ROWS.map((row) => ({ ...row })),
};

/**
 * A stored `level_rewards` payload in the current shape. Rows saved before the
 * GDD of 2026-11-16 can name a removed category (stamp, emote, companion):
 * such a row takes the current GDD columns, and its item becomes the new
 * category's placeholder (a STP / EMO / CMP item cannot be a Decal, Sticker or
 * Trail). Every other row is left as stored, so admin-set items survive.
 */
export function upgradeStoredLevelRewards(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const levels = (stored as { levels?: unknown }).levels;
  if (!Array.isArray(levels)) return stored;
  let changed = false;
  const next = levels.map((row: unknown, i) => {
    if (!row || typeof row !== 'object') return row;
    const r = row as Record<string, unknown>;
    const gdd = LEVEL_GDD_ROWS[i];
    if (!gdd || !(String(r.category) in REMOVED_LEVEL_CATEGORIES)) return row;
    changed = true;
    return {
      ...r,
      category: gdd.category,
      rarity: gdd.rarity,
      milestone: gdd.milestone,
      star: gdd.star,
      anchor: gdd.anchor,
      item_id: levelPlaceholderId(gdd.category, gdd.level),
      placeholder: true,
    };
  });
  return changed ? { ...stored, levels: next } : stored;
}
