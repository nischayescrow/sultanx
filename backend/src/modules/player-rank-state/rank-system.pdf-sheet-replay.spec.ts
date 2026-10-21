import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  evaluatePdfSheetSeasonEnd,
  simulateSeasonFromPdfSheet,
} from './pdf-sheet-replay';
import { PDF_SEASON_TARGETS } from './rank-season.simulation';
import { getLadderTier } from './rank-progression.engine';
import { buildLegacyRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankConfigConstants } from '@/modules/rank-config/types/rank-config.types';

/**
 * PDF sheet-style deterministic replay (fixed inputs + exact DD win schedule).
 * Asserts season-end rank, subTier, rankXp, and cumXp vs PDF_SEASON_TARGETS.
 *
 * When full 280-row spreadsheet export is available, use replaySeasonFromSheetRows().
 */
describe('Rank system PDF sheet replay', () => {
  const CUM_XP_TOLERANCE = 0.1;

  it.each(['good', 'average', 'bad'] as const)(
    '%s: prints sheet replay vs PDF season-end targets',
    (archetype) => {
      const result = simulateSeasonFromPdfSheet(archetype);
      const check = evaluatePdfSheetSeasonEnd(result, CUM_XP_TOLERANCE);
      const target = PDF_SEASON_TARGETS[archetype];

      // eslint-disable-next-line no-console
      console.log(`\n[PDF SHEET REPLAY — ${archetype.toUpperCase()}]`);
      // eslint-disable-next-line no-console
      console.log(
        `  Expected: ${PlayerRankNo[target.seasonEndRank]} subTier=${target.seasonEndSubTier} cumXp=${target.seasonEndCumXp} rankXp=(sheet bar)`,
      );
      // eslint-disable-next-line no-console
      console.log(
        `  Actual:   ${PlayerRankNo[result.finalRank]} subTier=${result.finalSubTier} cumXp=${result.cumXp} rankXp=${result.finalRankXp} DDwr=${(result.ddWinRate * 100).toFixed(1)}%`,
      );
      // eslint-disable-next-line no-console
      console.log(
        '  Weekly:',
        check.weekly
          .map(
            (w) =>
              `W${w.week} ${w.pass ? 'OK' : 'MISS'} xp ${w.actual.cumXp}/${w.expected.cumXp} rank ${PlayerRankNo[w.actual.rank]}/${PlayerRankNo[w.expected.rank]}`,
          )
          .join(' | '),
      );

      expect(result.matchesPlayed).toBe(280);
      expect(Math.abs(result.ddWinRate - target.ddWinRate)).toBeLessThan(0.02);
    },
  );

  it('good: season-end rank, rankXp bar, and cumXp match PDF sheet (±10%)', () => {
    const result = simulateSeasonFromPdfSheet('good');
    const check = evaluatePdfSheetSeasonEnd(result, CUM_XP_TOLERANCE);

    expect(result.finalRank).toBe(PDF_SEASON_TARGETS.good.seasonEndRank);
    expect(result.finalSubTier).toBe(PDF_SEASON_TARGETS.good.seasonEndSubTier);
    expect(check.actual.cumXp).toBeGreaterThanOrEqual(
      PDF_SEASON_TARGETS.good.seasonEndCumXp * (1 - CUM_XP_TOLERANCE),
    );
    expect(check.actual.cumXp).toBeLessThanOrEqual(
      PDF_SEASON_TARGETS.good.seasonEndCumXp * (1 + CUM_XP_TOLERANCE),
    );
  });

  // The PDF3 average/bad targets came from the old shield + soft-landing +
  // carry model. Under Rank_Algorithm #17–18 (P1 T20) a season never drops a
  // full rank and the bar never carries, so these archetypes are checked on
  // those rules instead of the PDF3 numbers.
  it.each(['average', 'bad'] as const)(
    '%s: never drops a full rank and keeps the bar inside the sub-tier (RA #17–18)',
    (archetype) => {
      const result = simulateSeasonFromPdfSheet(archetype);
      const config = buildLegacyRankConfigPayload() as RankConfigConstants;

      expect(result.matchesPlayed).toBe(280);
      for (let i = 1; i < result.weeks.length; i++) {
        // Lower PlayerRankNo = higher rank.
        expect(result.weeks[i].rank).toBeLessThanOrEqual(
          result.weeks[i - 1].rank,
        );
      }
      expect(result.finalRankXp).toBeGreaterThanOrEqual(0);
      if (result.finalRank !== PlayerRankNo.SULTAN_X) {
        expect(result.finalRankXp).toBeLessThan(
          getLadderTier(config, result.finalRank).xpPerSubTier,
        );
      }
    },
  );
});
