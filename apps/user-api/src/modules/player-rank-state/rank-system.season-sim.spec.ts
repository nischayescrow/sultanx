import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  evaluateSeasonAgainstPdf,
  MATCHES_PER_SEASON,
  PDF_SEASON_TARGETS,
  runMultiSeasonReport,
  simulateSeason,
  type PlayerArchetype,
} from './rank-season.simulation';

/**
 * PDF3 Good / Average / Bad season Monte Carlo.
 * Uses our RankXP calculator + progression engine (not a bit-exact PDF match log —
 * spreadsheet DP +10 differs from shipped +8 dominance).
 *
 * Hard assertions = rank trajectory. Soft = cumulative XP vs PDF spreadsheet.
 */
describe('Rank system season simulation (PDF3 archetypes)', () => {
  const RUNS = 25;
  const BASE_SEED = 20260821;

  it.each(['good', 'average', 'bad'] as PlayerArchetype[])(
    '%s: single season is 280 matches with weekly snapshots',
    (archetype) => {
      const sim = simulateSeason(archetype, BASE_SEED);
      expect(sim.matchesPlayed).toBe(MATCHES_PER_SEASON);
      expect(sim.weeks).toHaveLength(8);
      expect(sim.weeks[7].cumXp).toBe(sim.cumXp);
      expect(sim.ddWins + sim.ddLosses).toBeGreaterThan(100);
    },
  );

  it('good player typically reaches Sultan X', () => {
    const report = runMultiSeasonReport('good', RUNS, BASE_SEED);
    expect(report.passRate).toBeGreaterThanOrEqual(0.75);
    expect(report.sample.finalRank).toBe(PlayerRankNo.SULTAN_X);
    expect(report.avgFinalRank).toBeLessThanOrEqual(1.2);
  });

  it('average player typically reaches Fursan+ / near Ameer', () => {
    const report = runMultiSeasonReport('average', RUNS, BASE_SEED + 1);
    expect(report.passRate).toBeGreaterThanOrEqual(0.7);
    expect(report.avgFinalRank).toBeLessThanOrEqual(PlayerRankNo.FURSAN);
  });

  it('bad player typically stays Saqr or Salik (no Ameer balloon)', () => {
    const report = runMultiSeasonReport('bad', RUNS, BASE_SEED + 2);
    expect(report.passRate).toBeGreaterThanOrEqual(0.7);
    expect(report.avgFinalRank).toBeGreaterThanOrEqual(PlayerRankNo.SAQR - 0.5);
  });

  it('multi-run report prints PDF comparison (for human review)', () => {
    const reports = (['good', 'average', 'bad'] as PlayerArchetype[]).map(
      (a, i) => runMultiSeasonReport(a, RUNS, BASE_SEED + i * 100),
    );

    // eslint-disable-next-line no-console
    console.log('\n========== RANK SYSTEM SEASON SIM REPORT ==========');
    for (const r of reports) {
      const t = PDF_SEASON_TARGETS[r.archetype];
      const xpFailEntry = Object.entries(r.checkFailRates).find(([k]) =>
        k.startsWith('cum XP'),
      );
      const xpBandPass = 1 - (xpFailEntry?.[1] ?? 0);
      // eslint-disable-next-line no-console
      console.log(
        `\n[${r.archetype.toUpperCase()}] runs=${r.runs} trajectoryPass=${r.passCount}/${r.runs} (${(
          r.passRate * 100
        ).toFixed(0)}%) · xpBandPass≈${(xpBandPass * 100).toFixed(0)}%`,
      );
      // eslint-disable-next-line no-console
      console.log(
        `  PDF end: ${PlayerRankNo[t.seasonEndRank]} ~${t.seasonEndCumXp} XP · DD WR ${(
          t.ddWinRate * 100
        ).toFixed(0)}%`,
      );
      // eslint-disable-next-line no-console
      console.log(
        `  Sim avg: rank≈${r.avgFinalRank.toFixed(2)} (${PlayerRankNo[Math.round(r.avgFinalRank)]}) · cumXP=${Math.round(
          r.avgCumXp,
        )} · DD WR ${(r.avgDdWinRate * 100).toFixed(1)}% · avgXP/match=${(
          r.avgCumXp / MATCHES_PER_SEASON
        ).toFixed(1)}`,
      );
      // eslint-disable-next-line no-console
      console.log(
        `  Sample seed=${r.sample.seed}: ${PlayerRankNo[r.sample.finalRank]} XP=${r.sample.cumXp} events=${JSON.stringify(
          r.sample.eventCounts,
        )}`,
      );
      // eslint-disable-next-line no-console
      console.log(
        '  Weekly (sample): ' +
          r.sample.weeks
            .map(
              (w) =>
                `W${w.week}:${PlayerRankNo[w.rank]}/${w.cumXp}(+${w.weekGain})`,
            )
            .join(' | '),
      );
      if (Object.keys(r.checkFailRates).length) {
        // eslint-disable-next-line no-console
        console.log('  Soft/hard fail rates:', r.checkFailRates);
      }

      const ev = evaluateSeasonAgainstPdf(r.sample);
      expect(ev.checks.find((c) => c.name.includes('280'))?.pass).toBe(true);
    }
    // eslint-disable-next-line no-console
    console.log('====================================================\n');

    const overallPass =
      reports.reduce((s, r) => s + r.passCount, 0) /
      reports.reduce((s, r) => s + r.runs, 0);
    expect(overallPass).toBeGreaterThanOrEqual(0.7);
  });
});
