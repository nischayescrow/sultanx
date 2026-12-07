/** Redis key for one seasonal ladder row. */
export function playerRankStateCacheKey(
  userId: string,
  seasonId: number,
): string {
  return `playerRankState:${userId}:${seasonId}`;
}

/** SCAN pattern covering every season row for a user (rollover / account delete). */
export function playerRankStateUserPattern(userId: string): string {
  return `playerRankState:${userId}:*`;
}
