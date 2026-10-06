/**
 * RankXP applied to one member's season contribution.
 * Positive gains stop at `cap` (`0` means no cap).
 * Losses reduce the row, but never below 0.
 */
export function crewRankXpGrant(
  current: number,
  delta: number,
  cap: number,
): number {
  if (!Number.isFinite(delta) || delta === 0) return 0;
  if (delta < 0) {
    const available = Math.max(0, current);
    if (available === 0) return 0;
    return -Math.min(available, -delta);
  }
  if (!Number.isFinite(cap) || cap <= 0) return delta;
  return Math.max(0, Math.min(delta, cap - current));
}
