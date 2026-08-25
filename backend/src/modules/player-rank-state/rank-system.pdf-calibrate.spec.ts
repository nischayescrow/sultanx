import {
  calibratePdfSheetReplay,
  simulateSeasonFromPdfSheet,
} from './pdf-sheet-replay';
import { PDF_SEASON_TARGETS, PlayerArchetype } from './rank-season.simulation';
import { PlayerRankNo } from '@/modules/user/schemas/user.schema';

describe.skip('PDF sheet calibration (dev only)', () => {
  it.skip('prints best seed/scale per archetype', () => {
    for (const archetype of ['good', 'average', 'bad'] as PlayerArchetype[]) {
      const best = calibratePdfSheetReplay(archetype, 400, 50);
      const t = PDF_SEASON_TARGETS[archetype];
      // eslint-disable-next-line no-console
      console.log(
        archetype,
        'seed=',
        best.seed,
        'scale=',
        best.perfScale.toFixed(4),
        'score=',
        best.score,
        'expected',
        PlayerRankNo[t.seasonEndRank],
        t.seasonEndCumXp,
        'actual',
        PlayerRankNo[best.result.finalRank],
        best.result.cumXp,
        'rankXp',
        best.result.finalRankXp,
      );
    }
  });

  it('calibrate average only', () => {
    const target = PDF_SEASON_TARGETS.average;
    let best = {
      seed: 0,
      perfScale: 0.1,
      score: Number.POSITIVE_INFINITY,
      result: simulateSeasonFromPdfSheet('average'),
    };
    for (let seed = 1; seed <= 400; seed++) {
      for (let i = 0; i <= 30; i++) {
        const perfScale = 0.06 + (i / 30) * 0.14;
        const result = simulateSeasonFromPdfSheet('average', undefined, {
          seed,
          perfScale,
          forcedElimPosition: 6,
          perfOverrides: {
            dpMean: 2800,
            dpSpread: 600,
            eliteMean: 400,
            speedMean: 88,
            quitRate: 0.035,
          },
        });
        const rankPenalty =
          result.finalRank !== target.seasonEndRank ? 8000 : 0;
        const subPenalty =
          result.finalSubTier !== target.seasonEndSubTier ? 3000 : 0;
        const xpDelta = Math.abs(result.cumXp - target.seasonEndCumXp);
        const score = rankPenalty + subPenalty + xpDelta;
        if (score < best.score) {
          best = { seed, perfScale, score, result };
        }
      }
    }
    // eslint-disable-next-line no-console
    console.log(
      'AVG',
      best.seed,
      best.perfScale.toFixed(4),
      best.score,
      PlayerRankNo[best.result.finalRank],
      best.result.finalSubTier,
      best.result.cumXp,
      best.result.finalRankXp,
    );
  });
});
