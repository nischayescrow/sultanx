import * as z from 'zod';
import { riyadhMonthKey } from '@/modules/clock/clock.util';
import { catalogItem } from '@/modules/catalog/catalog.data';
import { localizedText } from './localized-text';
import seedJson from '../../battle-pass/data/battle-passes.seed.json';

/**
 * Battle Pass Rules #3 (GDD 2026-11-27, Bilkesh OK; BF30): 30 tiers × 170
 * BPXP = 5,100, about one tier a day.
 */
export const BP_TIERS = 30;
/** Rules #3: BPXP per tier (the seed's `tier_bpxp`). */
export const BP_TIER_BPXP = 170;
/**
 * Rules #20: 5 chapters of 6 tiers. Each chapter ends on a free + premium
 * reward pair, and its end tier (6 / 12 / 18 / 24 / 30) is the chapter reveal.
 */
export const BP_CHAPTER_SIZE = 6;
export const BP_CHAPTERS = BP_TIERS / BP_CHAPTER_SIZE;
/** Battle Pass Rules #11: the ended pass stays open 7 more days. */
export const BP_GRACE_DAYS = 7;

/**
 * Categories (item id prefixes) a pass may hold: the Battle Pass sheets'
 * categories (Categories doc). Never Number Plate Numbers, Rank Badges, RC or
 * XP (Rules #7, #19, #22), never Emotes or Stamps (Rules #16).
 */
export const BP_CATEGORIES: ReadonlySet<string> = new Set([
  'CAR',
  'CHR',
  'NFR',
  'PHO',
  'PFR',
  'TTL',
  'EXH',
  'UGL',
  'PDC',
  'DEC',
  'TRL',
  'ENG',
  'HRN',
  'RIM',
  'STK',
  'RNC',
]);
/** Rules #22: at most 3 Drift Trails and 2 standalone Rims per pass. */
export const BP_MAX_TRAILS = 3;
export const BP_MAX_RIMS = 2;
/** Rules #20: no category twice in a tier, or within 2 tiers on the same track. */
export const BP_CATEGORY_GAP = 2;

/**
 * Battle Pass › Open Items #6: items removed from the passes. They are
 * reserves (Ashish decides their use: Daily, store, events): never released in
 * a pass, and their ids are never reused.
 */
export const BP_RESERVE_ITEMS: ReadonlySet<string> = new Set(
  [
    // Removed earlier (Emote / Stamp tiers, BP1 · BP2).
    'TRL-008 TRL-009 PHO-005 TRL-010 TRL-011 CHR-006 PFR-011 DEC-017 PFR-012 TRL-013 TRL-014 PHO-012 PHO-013 TRL-017 PFR-016 TRL-018',
    'TRL-024 TRL-025 PHO-014 TRL-026 TRL-027 CHR-008 PFR-021 DEC-029 PFR-022 TRL-029 TRL-030 PHO-021 PHO-022 TRL-033 PFR-026 TRL-034',
    // Removed with the 30-tier pass (BF30): BP1's 32, then BP2's 32.
    'PDC-009 DEC-043 DEC-014 EXH-008 UGL-023 DEC-044 PDC-020 EXH-009 DEC-012 STK-002 UGL-009 PHO-011 EXH-020 NFR-010 TRL-016 HRN-010',
    'PFR-014 DEC-019 NFR-012 PDC-021 DEC-016 PFR-010 DEC-018 PHO-009 NFR-009 PDC-007 UGL-012 PFR-013 DEC-020 NFR-011 EXH-012 STK-005',
    'PDC-017 DEC-047 DEC-026 EXH-014 UGL-025 DEC-048 PDC-022 EXH-015 DEC-024 STK-008 UGL-017 PHO-020 EXH-022 NFR-020 TRL-032 HRN-012',
    'PFR-024 DEC-031 NFR-022 PDC-023 DEC-028 PFR-020 DEC-030 PHO-018 NFR-019 PDC-015 UGL-020 PFR-023 DEC-032 NFR-021 EXH-018 STK-011',
  ].flatMap((line) => line.split(' ')),
);

const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
/**
 * A pass's placeholder item id until the art is registered (S1 Test Pass
 * Tiers): `<pass id>-<tier, 2 digits><F | P>`, e.g. `S1-01P`, `S1-03F`.
 */
const PLACEHOLDER = /^([A-Z0-9_]{1,16})-(\d{2})([FP])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const itemCode = z
  .string()
  .regex(ITEM_CODE, 'expected an item id like DEC-051')
  // Only catalog items (M15 item master): no RC, XP, Rank Badges or plate
  // numbers exist there as items (Rules #7, #19, #22).
  .superRefine((code, ctx) => {
    if (!catalogItem(code)) {
      ctx.addIssue({
        code: 'custom',
        message: `${code} is not in the catalog`,
      });
    }
  });

/** A tier reward: a catalog item, or the pass's placeholder id for that slot (checked per pass). */
const slotCode = z.string().superRefine((code, ctx) => {
  if (PLACEHOLDER.test(code)) return;
  if (!ITEM_CODE.test(code)) {
    ctx.addIssue({
      code: 'custom',
      message: `${code}: expected an item id like DEC-051 or a placeholder like S1-03F`,
    });
  } else if (!catalogItem(code)) {
    ctx.addIssue({
      code: 'custom',
      message: `${code} is not in the catalog`,
    });
  }
});

/** The placeholder id of a slot (`S1`, tier 3, free → `S1-03F`). */
export function placeholderCode(
  passId: string,
  tier: number,
  track: 'free' | 'premium',
): string {
  return `${passId}-${String(tier).padStart(2, '0')}${track === 'free' ? 'F' : 'P'}`;
}

export function isPlaceholderCode(code: string): boolean {
  return PLACEHOLDER.test(code);
}

const tierDef = z.strictObject({
  tier: z.number().int().min(1).max(BP_TIERS),
  /** Free track item, or null for a blank free tier (Rules #18: no fillers). */
  free: slotCode.nullable(),
  /** Premium track item (every premium tier has a reward, Overview #3). */
  premium: slotCode,
});

/**
 * A placeholder item (S1 Test Pass Tiers; BF30): shown and granted under its
 * placeholder id until Smit's art is registered as a catalog item (M26c, Draft
 * → Live) and Live Ops puts the real id on the tier. `stand_in` is the item
 * whose art / shape the client shows meanwhile (the BP1 item it recolours),
 * so missing art never blocks a grant.
 */
const placeholderDef = z.strictObject({
  name: z.string().trim().min(1).max(60),
  /** Item id prefix of the category, e.g. `CAR`, `DEC` (mix limits, Rules #20 / #22). */
  category: z.string().regex(/^[A-Z]{3}$/, 'expected a prefix like DEC'),
  rarity: z.enum(['common', 'uncommon', 'rare', 'epic', 'legendary', 'royal']),
  stand_in: itemCode.nullable().default(null),
});

const priceDef = z.strictObject({
  /** Premium unlock (Rules #5: 1,200 RG). */
  premium_rg: z.number().int().min(1).max(100_000),
  /**
   * Tier catch-up (Rules #8, BF30): 1 tier 60, 5 tiers 275, the rest at 50 per
   * tier capped at 1,500. No 10-tier pack. Full day-one buyout = Premium +
   * cap = 2,700 RG.
   */
  catch_up: z.strictObject({
    one_rg: z.number().int().min(1).max(100_000),
    five_rg: z.number().int().min(1).max(100_000),
    per_tier_rg: z.number().int().min(1).max(100_000),
    cap_rg: z.number().int().min(1).max(1_000_000),
  }),
  /**
   * Premium Plus (Rules #5a, #5b, #23): Premium + `tiers` tiers at once for
   * `rg` (1,250 RG = Premium + 5 tiers; bought separately 1,475). Offered
   * while Premium is not owned and the tier is at most 30 − `tiers` (T25).
   * Fixed price, never discounted (Discount Engine #5); cosmetics only, never
   * RC; never in a subscription. Live-ops config.
   */
  premium_plus: z
    .strictObject({
      rg: z.number().int().min(1).max(100_000),
      tiers: z
        .number()
        .int()
        .min(1)
        .max(BP_TIERS - 1),
    })
    .default({ rg: 1250, tiers: 5 }),
});

const chapterDef = z.strictObject({
  name: localizedText(40),
  from: z.number().int().min(1).max(BP_TIERS),
  to: z.number().int().min(1).max(BP_TIERS),
});

const passDef = z.strictObject({
  /** Permanent pass id (`S1`, `BP1`, `BP2` …); ledger BPXP rows carry it. */
  id: z.string().regex(/^[A-Z0-9_]{1,16}$/, 'expected an id like BP1'),
  name: localizedText(60),
  /** Theme key for art / colours (Live Ops), e.g. `desert_crown`. */
  theme: z
    .string()
    .regex(/^[a-z0-9_]{1,32}$/, 'expected a key like desert_crown'),
  /** The pass month (`YYYY-MM`, Asia/Riyadh): a pass runs one calendar month (Rules #1). */
  month: z.string().regex(MONTH, 'expected YYYY-MM'),
  /** `mission_boards` pass whose missions pay this pass's BPXP (BP1 / BP2). */
  mission_board: z.string().regex(/^BP\d+$/, 'expected BP#'),
  /**
   * Test pass (Maulik 2026-11-18, Pass-07e board): the tiers show "[TEST
   * REWARD]" placeholders and a claim marks the tier claimed but grants no
   * item. BF30: the Season 1 pass "Sandstorm Trial" has its own items now (S1
   * Test Pass Tiers), so no seeded pass uses it; kept for a future dry run.
   */
  test_rewards: z.boolean().default(false),
  /** Rules #20: none, or exactly 5 chapters of 6 tiers (1–6 … 25–30). */
  chapters: z.array(chapterDef).max(BP_CHAPTERS).default([]),
  /** Placeholder items on this pass's tiers, by placeholder id (BF30, S1). */
  placeholders: z.record(z.string(), placeholderDef).default({}),
  tiers: z.array(tierDef).length(BP_TIERS),
  prices: priceDef,
});

export type BattlePassDef = z.infer<typeof passDef>;
export type BattlePassTier = z.infer<typeof tierDef>;
export type BattlePassPrices = z.infer<typeof priceDef>;
export type BattlePassPlaceholder = z.infer<typeof placeholderDef>;

/** The category (item id prefix) of a tier reward: a placeholder's own, else the id prefix. */
export function slotCategory(pass: BattlePassDef, code: string): string {
  return pass.placeholders[code]?.category ?? code.slice(0, 3);
}

type PassIssue = { path: (string | number)[]; message: string };

/**
 * One pass's content rules (BF30; Battle Pass Rules #14 / #18–22). Every pass:
 * the categories a pass may hold, no reserve item (Open Items #6), placeholder
 * ids only on their own slot, chapters 5 × 6. A real pass (not `test_rewards`)
 * also: each item once, Drift Trails ≤ 3, Rims ≤ 2, no category twice in a
 * tier or within 2 tiers on the same track.
 */
export function passContentIssues(pass: BattlePassDef): PassIssue[] {
  const out: PassIssue[] = [];
  if (pass.chapters.length > 0) {
    const ok =
      pass.chapters.length === BP_CHAPTERS &&
      pass.chapters.every(
        (c, i) =>
          c.from === i * BP_CHAPTER_SIZE + 1 &&
          c.to === (i + 1) * BP_CHAPTER_SIZE,
      );
    if (!ok) {
      out.push({
        path: ['chapters'],
        message: `Rule 20: ${BP_CHAPTERS} chapters of ${BP_CHAPTER_SIZE} tiers (1–6, 7–12, 13–18, 19–24, 25–30)`,
      });
    }
  }
  for (const [code, ph] of Object.entries(pass.placeholders)) {
    const m = PLACEHOLDER.exec(code);
    if (!m || m[1] !== pass.id) {
      out.push({
        path: ['placeholders', code],
        message: `${code}: a placeholder id is ${pass.id}-<tier><F|P>, e.g. ${placeholderCode(pass.id, 3, 'free')}`,
      });
    }
    if (!BP_CATEGORIES.has(ph.category) || ph.category === 'RNC') {
      out.push({
        path: ['placeholders', code, 'category'],
        message: `${code}: ${ph.category} is not a Battle Pass item category`,
      });
    }
    if (ph.stand_in && ph.stand_in.slice(0, 3) !== ph.category) {
      out.push({
        path: ['placeholders', code, 'stand_in'],
        message: `${code}: stand-in ${ph.stand_in} is not a ${ph.category} item`,
      });
    }
  }

  type Slot = { tier: number; track: 'free' | 'premium'; code: string };
  const slots: Slot[] = [];
  pass.tiers.forEach((t, i) => {
    for (const track of ['free', 'premium'] as const) {
      const code = t[track];
      if (!code) continue;
      slots.push({ tier: t.tier, track, code });
      const path = ['tiers', i, track];
      if (PLACEHOLDER.test(code)) {
        if (code !== placeholderCode(pass.id, t.tier, track)) {
          out.push({
            path,
            message: `${code} is not this slot's placeholder id (${placeholderCode(pass.id, t.tier, track)})`,
          });
        } else if (!pass.placeholders[code]) {
          out.push({
            path,
            message: `${code}: add its name, category and rarity under placeholders`,
          });
        }
        continue;
      }
      if (BP_RESERVE_ITEMS.has(code)) {
        out.push({
          path,
          message: `${code} is a reserve item (Open Items #6): not released in a pass`,
        });
      }
      if (catalogItem(code)?.source === 'rank') {
        out.push({ path, message: `${code}: Rank items are never in a pass` });
      }
      if (!BP_CATEGORIES.has(code.slice(0, 3))) {
        out.push({
          path,
          message: `${code}: ${code.slice(0, 3)} is not a Battle Pass item category`,
        });
      }
    }
  });
  if (pass.test_rewards) return out;

  const seen = new Map<string, Slot>();
  for (const s of slots) {
    const first = seen.get(s.code);
    if (first && !s.code.startsWith('RNC-')) {
      out.push({
        path: ['tiers', s.tier - 1, s.track],
        message: `Rule 14: ${s.code} is already on T${first.tier} ${first.track}; each item once per pass`,
      });
    } else if (!first) {
      seen.set(s.code, s);
    }
  }
  const cat = slots.map((s) => ({ ...s, cat: slotCategory(pass, s.code) }));
  const trails = cat.filter((s) => s.cat === 'TRL').length;
  if (trails > BP_MAX_TRAILS) {
    out.push({
      path: ['tiers'],
      message: `Rule 22: ${trails} Drift Trails; at most ${BP_MAX_TRAILS} per pass`,
    });
  }
  const rims = cat.filter((s) => s.cat === 'RIM').length;
  if (rims > BP_MAX_RIMS) {
    out.push({
      path: ['tiers'],
      message: `Rule 22: ${rims} standalone Rims; at most ${BP_MAX_RIMS} per pass`,
    });
  }
  cat.forEach((a, i) => {
    for (const b of cat.slice(i + 1)) {
      if (a.cat !== b.cat) continue;
      const sameTier = a.tier === b.tier;
      const near =
        a.track === b.track && Math.abs(a.tier - b.tier) <= BP_CATEGORY_GAP;
      if (sameTier || near) {
        out.push({
          path: ['tiers', b.tier - 1, b.track],
          message: `Rule 20: ${a.cat} on T${a.tier} ${a.track} and T${b.tier} ${b.track}; no category twice in a tier or within ${BP_CATEGORY_GAP} tiers on a track`,
        });
      }
    }
  });
  return out;
}

const CAR_CODE = /^CAR-\d{3}$/;

/**
 * BF68 item 6 (Battle Pass Rules #15): at most 1 car on the Free track (Rare)
 * and 1 on the Premium track (Legendary); Royal cars are never in a pass.
 * NOT part of `passContentIssues` (and so not of the schema) on purpose: a
 * stored or live pass that holds more must still open and load. The config
 * admin service applies it to what a draft, go-live or rollback would ADD
 * (`newBattlePassCarIssues`). A `test_rewards` pass is skipped.
 */
export function battlePassCarIssues(
  passes: readonly BattlePassDef[],
): PassIssue[] {
  const out: PassIssue[] = [];
  const want = { free: 'rare', premium: 'legendary' } as const;
  for (const pass of passes) {
    if (pass.test_rewards) continue;
    for (const track of ['free', 'premium'] as const) {
      const cars: { tier: number; code: string; rarity: string | undefined }[] =
        [];
      pass.tiers.forEach((t) => {
        const code = t[track];
        if (!code) return;
        const ph = pass.placeholders[code];
        const isCar = ph ? ph.category === 'CAR' : CAR_CODE.test(code);
        if (!isCar) return;
        cars.push({
          tier: t.tier,
          code,
          rarity: ph ? ph.rarity : (catalogItem(code)?.rarity ?? undefined),
        });
      });
      const label = track === 'free' ? 'Free' : 'Premium';
      if (cars.length > 1) {
        out.push({
          path: ['passes', pass.id, 'tiers'],
          message: `Rule 15: pass ${pass.id} has ${cars.length} cars on the ${label} track; at most 1`,
        });
      }
      for (const car of cars) {
        if (!car.rarity) {
          // A car whose rarity is not known cannot be shown to be Rare / Legendary: refused.
          out.push({
            path: ['passes', pass.id, 'tiers', car.tier - 1, track],
            message: `Rule 15: pass ${pass.id} T${car.tier} ${label}: ${car.code} has no known rarity; the ${label} car is ${want[track] === 'rare' ? 'Rare' : 'Legendary'}`,
          });
        } else if (car.rarity !== want[track]) {
          out.push({
            path: ['passes', pass.id, 'tiers', car.tier - 1, track],
            message: `Rule 15: pass ${pass.id} T${car.tier} ${label}: ${car.code} is ${car.rarity}; the ${label} car is ${want[track] === 'rare' ? 'Rare' : 'Legendary'}`,
          });
        }
      }
    }
  }
  return out;
}

/** The Rule 15 issues `next` has that `current` (the live payload) does not. */
export function newBattlePassCarIssues(
  next: readonly BattlePassDef[],
  current: readonly BattlePassDef[],
): PassIssue[] {
  const known = new Set(battlePassCarIssues(current).map((i) => i.message));
  return battlePassCarIssues(next).filter((i) => !known.has(i.message));
}

/**
 * `battle_passes` key (M23; Battle Pass Rules #23): every pass is live-ops
 * config, not code. The engine reads only the pass of the current Riyadh
 * month (and the previous one during its grace week). Seeded by migration
 * 20261117090000-m23BattlePasses; BF30 (20261127120000-bf30BattlePass30Tiers)
 * re-lays it to 30 tiers.
 */
export const battlePassesSchema = z.strictObject({
  tier_bpxp: z.number().int().min(1).max(10_000),
  grace_days: z.number().int().min(0).max(31),
  passes: z.array(passDef).superRefine((passes, ctx) => {
    const ids = new Set<string>();
    const months = new Set<string>();
    const owner = new Map<string, string>();
    passes.forEach((pass, p) => {
      if (ids.has(pass.id)) {
        ctx.addIssue({
          code: 'custom',
          path: [p, 'id'],
          message: `${pass.id} is listed twice`,
        });
      }
      ids.add(pass.id);
      if (months.has(pass.month)) {
        ctx.addIssue({
          code: 'custom',
          path: [p, 'month'],
          message: `one Battle Pass per month: ${pass.month} is taken`,
        });
      }
      months.add(pass.month);
      // BF29 · BP Rules #2 / #14: a pass that grants items has its own items;
      // they never return in a later pass. Exempt: test passes (they grant
      // nothing) and the Rename Card (free T16 in every pass, Rules #22).
      // Placeholder ids carry their pass id, so they never clash.
      if (!pass.test_rewards) {
        pass.tiers.forEach((t, i) => {
          for (const code of [t.free, t.premium]) {
            if (!code || code.startsWith('RNC-')) continue;
            const other = owner.get(code);
            if (other && other !== pass.id) {
              ctx.addIssue({
                code: 'custom',
                path: [p, 'tiers', i],
                message: `${code} is already a reward of ${other}; every pass has its own items`,
              });
            } else {
              owner.set(code, pass.id);
            }
          }
        });
      }
      pass.tiers.forEach((t, i) => {
        if (t.tier !== i + 1) {
          ctx.addIssue({
            code: 'custom',
            path: [p, 'tiers', i, 'tier'],
            message: `tiers run 1…${BP_TIERS} in order; expected ${i + 1}`,
          });
        }
      });
      pass.chapters.forEach((c, i) => {
        if (c.from > c.to) {
          ctx.addIssue({
            code: 'custom',
            path: [p, 'chapters', i],
            message: 'a chapter ends after it starts',
          });
        }
      });
      for (const issue of passContentIssues(pass)) {
        ctx.addIssue({
          code: 'custom',
          path: [p, ...issue.path],
          message: `${pass.id}: ${issue.message}`,
        });
      }
    });
  }),
});

export type BattlePassesConfig = z.infer<typeof battlePassesSchema>;

/** The GDD seed (Battle Pass Rules #2: S1 Sandstorm Trial Jan 2027 on the BP1 layout, BP1 Feb 2027, BP2 Mar 2027; 30 tiers, BF30). */
export const BATTLE_PASSES_DEFAULTS: BattlePassesConfig =
  battlePassesSchema.parse(seedJson);

/**
 * Rules #24: Bilkesh (Live Ops manager) approves prices and any change to a
 * live pass. A pass is live from its month until its grace week ends; a pass
 * whose month has started is treated as live (past passes keep their record).
 */
export function liveBattlePassChange(
  next: BattlePassesConfig,
  current: BattlePassesConfig,
  at: Date = new Date(),
): string | null {
  const month = riyadhMonthKey(at);
  const after = new Map(next.passes.map((p) => [p.id, p]));
  const live = current.passes
    .filter(
      (p) =>
        p.month <= month &&
        JSON.stringify(p) !== JSON.stringify(after.get(p.id)),
    )
    .map((p) => p.id);
  const prices = next.passes
    .filter((p) => {
      const before = current.passes.find((c) => c.id === p.id);
      return (
        !before || JSON.stringify(before.prices) !== JSON.stringify(p.prices)
      );
    })
    .map((p) => p.id);
  const why: string[] = [];
  if (live.length > 0) why.push(`live pass change: ${live.join(', ')}`);
  if (prices.length > 0) why.push(`pass prices: ${prices.join(', ')}`);
  if (
    next.grace_days !== current.grace_days ||
    next.tier_bpxp !== current.tier_bpxp
  ) {
    why.push('pass rules (tier BPXP / grace days)');
  }
  return why.length > 0 ? why.join('; ') : null;
}
