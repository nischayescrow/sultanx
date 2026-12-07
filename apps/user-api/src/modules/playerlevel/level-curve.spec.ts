import {
  cumulativeLxp,
  LEVEL_CAP,
  levelForXp,
  levelProgress,
  levelTargetFor,
  MAX_TOTAL_LXP,
} from './level-curve';

/** GDD Level Rewards › Levels, column "Cumulative LXP" for L1–L50. */
const GDD_CUMULATIVE = [
  0, 100, 300, 600, 1000, 1500, 2100, 2800, 3600, 4500, 5500, 6600, 7800, 9100,
  10500, 12000, 13600, 15300, 17100, 19000, 21000, 23100, 25300, 27600, 30000,
  32500, 35100, 37800, 40600, 43500, 46500, 49600, 52800, 56100, 59500, 63000,
  66600, 70300, 74100, 78000, 82000, 86100, 90300, 94600, 99000, 103500,
  108100, 112800, 117600, 122500,
];

describe('Player Level curve (GDD Level Rewards R1, R8)', () => {
  it('matches the GDD cumulative LXP for every level (100 × N per step)', () => {
    expect(GDD_CUMULATIVE).toHaveLength(LEVEL_CAP);
    GDD_CUMULATIVE.forEach((xp, i) => {
      expect(cumulativeLxp(i + 1)).toBe(xp);
      if (i > 0) expect(xp - GDD_CUMULATIVE[i - 1]).toBe(100 * i);
    });
    expect(MAX_TOTAL_LXP).toBe(122_500);
  });

  it('finds the level of an LXP total, capped at Level 50', () => {
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(99)).toBe(1);
    expect(levelForXp(100)).toBe(2);
    expect(levelForXp(6600)).toBe(12);
    expect(levelForXp(122_499)).toBe(49);
    expect(levelForXp(122_500)).toBe(50);
    expect(levelForXp(10_000_000)).toBe(50);
    GDD_CUMULATIVE.forEach((xp, i) => {
      expect(levelForXp(xp)).toBe(i + 1);
      if (xp > 0) expect(levelForXp(xp - 1)).toBe(i);
    });
  });

  it('L49 needs 4,900 LXP to reach L50; the target stays at the cap', () => {
    expect(levelTargetFor(49) - cumulativeLxp(49)).toBe(4900);
    expect(levelTargetFor(1)).toBe(100);
    expect(levelTargetFor(50)).toBe(122_500);
  });

  it("the bar is full at the cap ('Max level') and never divides by zero", () => {
    expect(levelProgress(50, 122_500)).toEqual({
      level: 50,
      isMaxLevel: true,
      currentBaseXp: 122_500,
      levelTarget: 122_500,
      fill: 1,
    });
    expect(levelProgress(49, 117_600 + 2450)).toMatchObject({
      isMaxLevel: false,
      currentBaseXp: 117_600,
      levelTarget: 122_500,
      fill: 0.5,
    });
    expect(levelProgress(1, 0).fill).toBe(0);
  });
});
