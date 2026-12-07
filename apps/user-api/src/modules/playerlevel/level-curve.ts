/**
 * Player Level curve (GDD Level Rewards R1, R8): level N → N+1 costs
 * 100 × N LXP; Level 50 is the cap (122,500 LXP) and LXP stops there.
 */
export const LEVEL_CAP = 50;
export const LXP_PER_LEVEL_STEP = 100;

/** Total LXP needed to reach `level` (L1 = 0, L2 = 100, L50 = 122,500). */
export function cumulativeLxp(level: number): number {
  const l = Math.min(Math.max(Math.floor(level), 1), LEVEL_CAP);
  return (LXP_PER_LEVEL_STEP * l * (l - 1)) / 2;
}

/** LXP at the cap; `totalXp` never goes above it. */
export const MAX_TOTAL_LXP = cumulativeLxp(LEVEL_CAP);

/** The level a lifetime LXP total reaches (1–50). */
export function levelForXp(totalXp: number): number {
  const xp = Math.max(0, Math.floor(totalXp || 0));
  // Largest L with 50·L·(L−1) ≤ xp.
  let level = Math.floor(
    (1 + Math.sqrt(1 + (8 * xp) / LXP_PER_LEVEL_STEP)) / 2,
  );
  while (level > 1 && cumulativeLxp(level) > xp) level--;
  while (level < LEVEL_CAP && cumulativeLxp(level + 1) <= xp) level++;
  return Math.min(Math.max(level, 1), LEVEL_CAP);
}

/** `users.levelTarget`: LXP of the next level, or the cap total at Level 50. */
export function levelTargetFor(level: number): number {
  return level >= LEVEL_CAP ? MAX_TOTAL_LXP : cumulativeLxp(level + 1);
}

export type LevelProgress = {
  level: number;
  isMaxLevel: boolean;
  /** LXP at the start of the current level. */
  currentBaseXp: number;
  levelTarget: number;
  /** Bar fill 0–1; full at the cap ('Max level'). */
  fill: number;
};

/** Level bar state for a level and a lifetime LXP total. */
export function levelProgress(level: number, totalXp: number): LevelProgress {
  const l = Math.min(Math.max(Math.floor(level || 1), 1), LEVEL_CAP);
  const isMaxLevel = l >= LEVEL_CAP;
  const currentBaseXp = cumulativeLxp(l);
  const levelTarget = levelTargetFor(l);
  const span = levelTarget - currentBaseXp;
  const fill = isMaxLevel
    ? 1
    : span > 0
      ? Math.min(Math.max((totalXp - currentBaseXp) / span, 0), 1)
      : 0;
  return {
    level: l,
    isMaxLevel,
    currentBaseXp,
    levelTarget,
    fill: Math.round(fill * 100) / 100,
  };
}
