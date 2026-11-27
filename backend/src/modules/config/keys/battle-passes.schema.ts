import * as z from 'zod';
import { riyadhMonthKey } from '@/modules/clock/clock.util';
import { catalogItem } from '@/modules/catalog/catalog.data';
import { localizedText } from './localized-text';
import seedJson from '../../battle-pass/data/battle-passes.seed.json';

/** Battle Pass S1 Rules #3: 50 tiers × 100 BPXP. */
export const BP_TIERS = 50;
/** Battle Pass S1 Rules #11: the ended pass stays open 7 more days. */
export const BP_GRACE_DAYS = 7;

const ITEM_CODE = /^[A-Z]{3}-\d{3}$/;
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

const tierDef = z.strictObject({
  tier: z.number().int().min(1).max(BP_TIERS),
  /** Free track item, or null for a blank free tier (Rules #18: no fillers). */
  free: itemCode.nullable(),
  /** Premium track item (every premium tier has a reward, Overview #3). */
  premium: itemCode,
});

const priceDef = z.strictObject({
  /** Premium unlock (Rules #5: 1,200 RG). */
  premium_rg: z.number().int().min(1).max(100_000),
  /** Tier catch-up (Rules #8): 1 tier, 5 tiers, 10 tiers, the rest per tier with a cap. */
  catch_up: z.strictObject({
    one_rg: z.number().int().min(1).max(100_000),
    five_rg: z.number().int().min(1).max(100_000),
    ten_rg: z.number().int().min(1).max(100_000),
    per_tier_rg: z.number().int().min(1).max(100_000),
    cap_rg: z.number().int().min(1).max(1_000_000),
  }),
  /**
   * Premium Plus (Rules #5a, #5b, #23): Premium + `tiers` tiers at once for
   * `rg` (1,450 RG = Premium + 10 tiers; bought separately 1,700). Offered
   * while Premium is not owned and the tier is at most 50 − `tiers`. Fixed
   * price, never discounted (Discount Engine #5). Live-ops config.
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
    .default({ rg: 1450, tiers: 10 }),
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
   * Test pass (S1, BP Rule 2; Maulik 2026-11-18, Pass-07e board): the tiers
   * show "[TEST REWARD]" placeholders and a claim marks the tier claimed but
   * grants no item. The tier items stay as the stand-in shape / art.
   *
   * BF29 (BP Rule 2, GDD 2026-11-26): the Season 1 test pass is sold like any
   * pass (Premium, Premium Plus, catch-up) and its rewards are its own items
   * on the BP1 tier layout. TODO(Maulik §25, Ashish): the S1 items are not in
   * the GDD yet. When they are, Live Ops sets S1's tiers to them and turns
   * `test_rewards` off; the schema then refuses any item another pass uses.
   */
  test_rewards: z.boolean().default(false),
  chapters: z.array(chapterDef).max(10).default([]),
  tiers: z.array(tierDef).length(BP_TIERS),
  prices: priceDef,
});

export type BattlePassDef = z.infer<typeof passDef>;
export type BattlePassTier = z.infer<typeof tierDef>;
export type BattlePassPrices = z.infer<typeof priceDef>;

/**
 * `battle_passes` key (M23; Battle Pass S1 Rules #23, Ashish 2026-10-22):
 * every pass is live-ops config, not code. The engine reads only the pass of
 * the current Riyadh month (and the previous one during its grace week).
 * Seeded by migration 20261117090000-m23BattlePasses with the GDD tables.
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
      // nothing) and the Rename Card (free T26 in every pass, Rules #22).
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
    });
  }),
});

export type BattlePassesConfig = z.infer<typeof battlePassesSchema>;

/** The GDD seed (Battle Pass S1 Rules #2: S1 test pass Jan 2027 = BP1 table, BP1 Feb 2027, BP2 Mar 2027). */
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
