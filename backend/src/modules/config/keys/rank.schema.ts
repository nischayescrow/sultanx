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

/**
 * Where a player starts the new season (`sub_tier` 1|2|3 = I|II|III).
 * BF34b NEW-10 (Ashish 2026-11-30 #6, Maulik §99): only `carry_pct` is
 * stored and edited; the start RXP is calculated as
 * MROUND(sub-tier size × carry %, 5) (`softResetXp`, RA Formulas #22).
 */
const softResetTarget = z
  .strictObject({
    rank: rankName,
    sub_tier: z.number().int().min(1).max(3).nullable(),
    carry_pct: z.number().int().min(0).max(100),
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
 * - `streak_scope` (G-08): what the RankXP win streak counts across. RA
 *   Formulas #7 (GDD 2026-10-21): it resets on loss, draw, quit or a new
 *   session, so the default is `session`. The EXP MO-02 streak is per play
 *   session too (H-#3) and is not set here.
 * - `soft_reset` (G-09): RA Season Reset sheet, keyed by last season's peak
 *   rank: start rank, sub-tier and carry %. RXP = MROUND(sub-tier size ×
 *   carry %, 5) (RA Formulas #22), so Malik → Fursan III is 565
 *   (75 % × 750 = 562.5). The sub-tier size is the start rank's
 *   `xpPerSubTier` on the active rank-config ladder (Maulik §103 #1).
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
  streak_scope: 'session',
  // RA Formulas #22: 75 % Sultan X / Malik / Ameer, 50 % Fursan, 25 % Saqr,
  // 0 Salik → 750 · 565 · 375 · 250 · 125 · 0 RXP on the launch ladder.
  soft_reset: {
    sultan_x: { rank: 'ameer', sub_tier: 3, carry_pct: 75 },
    malik: { rank: 'fursan', sub_tier: 3, carry_pct: 75 },
    ameer: { rank: 'saqr', sub_tier: 3, carry_pct: 75 },
    fursan: { rank: 'saqr', sub_tier: 2, carry_pct: 50 },
    saqr: { rank: 'saqr', sub_tier: 1, carry_pct: 25 },
    salik: { rank: 'salik', sub_tier: null, carry_pct: 0 },
  },
};

/** RA Formulas #22: MROUND(x, 5); halves round up (562.5 → 565). */
export function mround5(value: number): number {
  return Math.floor(value / 5 + 0.5) * 5;
}

/**
 * Start RXP for one row: MROUND(sub-tier size × carry %, 5), kept below the
 * sub-tier size (Maulik §103 #1): reaching the size would promote, so 100 %
 * lands on the last multiple of 5 under it.
 */
export function softResetXp(carryPct: number, subTierSize: number): number {
  const below = Math.max(0, Math.ceil(subTierSize / 5) * 5 - 5);
  return Math.min(mround5((subTierSize * carryPct) / 100), below);
}

/**
 * Sub-tier size (RXP) of each rank, RA Formulas #16 (= rank-config
 * `DEFAULT_RANK_LADDER`, checked by rank.schema.spec). Only used to read a
 * stored pre-NEW-10 `xp` table as carry % (`upgradeStoredRank`, the
 * `bf34bRankCarryPct` migration fallback). The live soft reset reads the
 * active rank-config ladder (Maulik §103 #1).
 */
export const LAUNCH_SUB_TIER_SIZE: Readonly<Record<RankName, number>> = {
  salik: 200,
  saqr: 500,
  fursan: 750,
  ameer: 1000,
  malik: 2000,
  sultan_x: 5000,
};

/**
 * Reads a stored pre-NEW-10 table (`xp` per row) as `carry_pct`: the whole
 * percent whose calculated RXP gives back the stored `xp` on the launch
 * ladder (750 → 75 % etc.). The `bf34bRankCarryPct` migration writes the
 * same values.
 */
export function upgradeStoredRank(stored: unknown): unknown {
  if (!stored || typeof stored !== 'object') return stored;
  const table = (stored as { soft_reset?: unknown }).soft_reset;
  if (!table || typeof table !== 'object') return stored;
  let changed = false;
  const next: Record<string, unknown> = {};
  for (const [peak, row] of Object.entries(table)) {
    if (
      row &&
      typeof row === 'object' &&
      'xp' in row &&
      !('carry_pct' in row)
    ) {
      const { xp, ...rest } = row as { xp: unknown; rank?: unknown };
      const size = LAUNCH_SUB_TIER_SIZE[rest.rank as RankName];
      next[peak] = { ...rest, carry_pct: carryPctFor(xp, size) };
      changed = true;
    } else {
      next[peak] = row;
    }
  }
  return changed ? { ...stored, soft_reset: next } : stored;
}

/** Smallest whole % whose calculated RXP equals `xp`, else the nearest. */
export function carryPctFor(xp: unknown, size: number | undefined): unknown {
  if (typeof xp !== 'number' || !size) return xp;
  let best = 0;
  for (let pct = 0; pct <= 100; pct += 1) {
    const at = softResetXp(pct, size);
    if (at === xp) return pct;
    if (Math.abs(at - xp) < Math.abs(softResetXp(best, size) - xp)) best = pct;
  }
  return best;
}
