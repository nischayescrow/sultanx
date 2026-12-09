import { BadRequestException } from '@nestjs/common';

/**
 * Rank Algorithm Formulas #21: where each season-end rank starts the new
 * season (`sub_tier` 1|2|3 = I|II|III, null = no sub-tiers). Fixed by the
 * GDD: admin edits only the carry % (#22, ADM-43; QA TC-866). Same start
 * positions as DriftGame `RANK_DEFAULTS.soft_reset` (change both together).
 */
export const RANK_SOFT_RESET_START: Readonly<
  Record<string, { rank: string; sub_tier: number | null }>
> = {
  sultan_x: { rank: 'ameer', sub_tier: 3 },
  malik: { rank: 'fursan', sub_tier: 3 },
  ameer: { rank: 'saqr', sub_tier: 3 },
  fursan: { rank: 'saqr', sub_tier: 2 },
  saqr: { rank: 'saqr', sub_tier: 1 },
  salik: { rank: 'salik', sub_tier: null },
};

export interface RankStartIssue {
  path: string;
  message: string;
}

/**
 * Rows of a `rank` payload whose start rank or sub-tier is not the GDD's.
 * A missing or malformed table is left to the game's schema check.
 */
export function rankStartIssues(payload: unknown): RankStartIssue[] {
  const table = (payload as { soft_reset?: unknown } | null | undefined)
    ?.soft_reset;
  if (!table || typeof table !== 'object') return [];
  const issues: RankStartIssue[] = [];
  for (const [peak, start] of Object.entries(RANK_SOFT_RESET_START)) {
    const row = (table as Record<string, unknown>)[peak] as
      | { rank?: unknown; sub_tier?: unknown }
      | undefined;
    if (!row || typeof row !== 'object') continue;
    if (row.rank !== start.rank) {
      issues.push({
        path: `soft_reset.${peak}.rank`,
        message: `fixed at ${start.rank} by the GDD (Rank Algorithm #21); only the carry % can change`,
      });
    }
    if (row.sub_tier !== start.sub_tier) {
      issues.push({
        path: `soft_reset.${peak}.sub_tier`,
        message: `fixed at ${start.sub_tier ?? 'none'} by the GDD (Rank Algorithm #21); only the carry % can change`,
      });
    }
  }
  return issues;
}

/**
 * Refuses a `rank` payload that moves a start rank or sub-tier, in the same
 * shape as the game's CONFIG_INVALID (the editor lists `issues`). Other keys
 * pass through to the game unchanged.
 */
export function assertRankStartFixed(key: string, payload: unknown): void {
  if (key !== 'rank') return;
  const issues = rankStartIssues(payload);
  if (issues.length === 0) return;
  throw new BadRequestException({
    message:
      'The soft reset start rank and sub-tier are fixed by the GDD (Rank Algorithm #21); only the carry % can change',
    code: 'RANK_START_FIXED',
    issues,
  });
}
