import type { AntiCheatThresholds } from './thresholds';
import { Finding, RuleId, Verdict } from './types';

/**
 * Outlier vs the player's own last 50 validated matches in the mode
 * (§2.5, AC-R11): z > 4 → REVIEW only, rewards still paid. High side only.
 */
export function outlierRule(
  points: number,
  history: number[],
  th: AntiCheatThresholds,
): Finding[] {
  if (history.length < th.outlier_min_history) return [];
  const mean = history.reduce((a, b) => a + b, 0) / history.length;
  const variance =
    history.reduce((a, b) => a + (b - mean) ** 2, 0) / history.length;
  const sd = Math.sqrt(variance);
  if (sd === 0) return [];
  const z = (points - mean) / sd;
  if (z <= th.outlier_z) return [];
  return [
    {
      rule: RuleId.OUTLIER,
      verdict: Verdict.REVIEW,
      detail: `z=${z.toFixed(2)} (${points} vs mean ${mean.toFixed(0)} over ${history.length})`,
    },
  ];
}

/** Alt-farm: more than `repeat_opponent_per_day` matches with one opponent in a Riyadh day → REVIEW. */
export function repeatOpponentRule(
  counts: { opponent: string; matches: number }[],
  th: AntiCheatThresholds,
): Finding[] {
  return counts
    .filter((c) => c.matches > th.repeat_opponent_per_day)
    .map((c) => ({
      rule: RuleId.REPEAT_OPPONENT,
      verdict: Verdict.REVIEW,
      detail: `${c.matches} matches today vs ${c.opponent}`,
    }));
}
