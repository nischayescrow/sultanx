// Copied from DriftGame backend/src/modules/config/keys/rank.schema.ts by `npm run config:sync`. Do not edit here.
/* eslint-disable */
import * as z from 'zod';

/** Rank names as in the match contract (`RankName`), lowest first. */
export const RANK_NAMES = [
  'salik',
  'saqr',
  'fursan',
  'ameer',
  'malik',
  'sultan_x',
] as const;

export type RankName = (typeof RANK_NAMES)[number];

/** Salik and Sultan X have no sub-tiers. */
const SINGLE_TIER: ReadonlySet<RankName> = new Set(['salik', 'sultan_x']);

const rankName = z.enum(RANK_NAMES);

/** Where a player starts the new season (`sub_tier` 1|2|3 = I|II|III). */
const softResetTarget = z
  .strictObject({
    rank: rankName,
    sub_tier: z.number().int().min(1).max(3).nullable(),
    xp: z.number().int().min(0).max(5_000),
  })
  .superRefine((target, ctx) => {
    const single = SINGLE_TIER.has(target.rank);
    if (single !== (target.sub_tier === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['sub_tier'],
        message: single
          ? `${target.rank} has no sub-tiers (sub_tier must be null)`
          : `${target.rank} needs sub_tier 1-3`,
      });
    }
  });

/**
 * `rank` key: rank rules that are config placeholders (P1 plan §5.1).
 *
 * - `streak_scope` (G-08): what the RankXP win streak counts across. RA says
 *   only "resets on loss or draw", so the default is `season`; the EXP
 *   MO-02 streak stays per play session (H-#3) and is not set here.
 * - `soft_reset` (G-09): RA Season Reset sheet, keyed by last season's peak
 *   rank. Malik uses the table value 565 (75 % × 750 would be 562.5).
 *
 * Editable by ADMIN and DESIGN.
 */
export const rankSchema = z.strictObject({
  streak_scope: z.enum(['season', 'session']),
  soft_reset: z
    .strictObject({
      salik: softResetTarget,
      saqr: softResetTarget,
      fursan: softResetTarget,
      ameer: softResetTarget,
      malik: softResetTarget,
      sultan_x: softResetTarget,
    })
    .superRefine((table, ctx) => {
      // A soft reset never places a player above last season's peak.
      for (const peak of RANK_NAMES) {
        const target = table[peak];
        if (RANK_NAMES.indexOf(target.rank) > RANK_NAMES.indexOf(peak)) {
          ctx.addIssue({
            code: 'custom',
            path: [peak, 'rank'],
            message: `soft reset from ${peak} cannot start above ${peak}`,
          });
        }
      }
    }),
});

export type RankConfig = z.infer<typeof rankSchema>;

export const RANK_DEFAULTS: RankConfig = {
  streak_scope: 'season',
  soft_reset: {
    sultan_x: { rank: 'ameer', sub_tier: 3, xp: 750 },
    malik: { rank: 'fursan', sub_tier: 3, xp: 565 },
    ameer: { rank: 'saqr', sub_tier: 3, xp: 375 },
    fursan: { rank: 'saqr', sub_tier: 2, xp: 250 },
    saqr: { rank: 'saqr', sub_tier: 1, xp: 125 },
    salik: { rank: 'salik', sub_tier: null, xp: 0 },
  },
};
