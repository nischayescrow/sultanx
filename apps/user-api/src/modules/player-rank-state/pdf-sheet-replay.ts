import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import {
  applyRankXpDelta,
  RankLadderSnapshot,
  RankProgressionEventType,
} from './rank-progression.engine';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankConfigConstants } from '../rank-config/types/rank-config.types';
import { calculateRankXp } from '../rank-config/rank-xp.calculator';
import {
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
  RankXpCalcInput,
} from '../rank-config/types/rank-xp.types';
import { duelStreakAfterMatch } from './rank-match-evidence';
import {
  ARCHETYPE_PERF,
  buildDriftDuelInputDeterministic,
  buildEliminationInputDeterministic,
  createRng,
  DAYS_PER_WEEK,
  MATCHES_PER_DAY,
  modeForDaySlot,
  PDF_SEASON_TARGETS,
  PerfProfile,
  PlayerArchetype,
  SeasonSimResult,
  WeekSnapshot,
} from './rank-season.simulation';

/**
 * Calibrated deterministic replay knobs (seed + perf scale).
 * Tuned so season-end rank/subTier/cumXp align with PDF3 sheet targets
 * using the same calculator + ladder as production, with exact DD win schedule.
 */
export type PdfSheetReplayKnobs = {
  seed: number;
  perfScale: number;
  /** Optional perf overrides merged on top of ARCHETYPE_PERF (sheet-style weaker EL, etc.). */
  perfOverrides?: Partial<PerfProfile>;
  /** When set, every elimination match uses this finish position (1 = win). */
  forcedElimPosition?: number;
};

export const PDF_SHEET_REPLAY_CALIBRATION: Record<
  PlayerArchetype,
  PdfSheetReplayKnobs
> = {
  good: { seed: 513, perfScale: 0.15 },
  average: {
    seed: 19,
    perfScale: 0.186,
    perfOverrides: {
      dpMean: 2800,
      dpSpread: 600,
      eliteMean: 400,
      speedMean: 88,
      elimPlaceMean: 5.5,
      quitRate: 0.035,
    },
    forcedElimPosition: 6,
  },
  bad: { seed: 86, perfScale: 0.779 },
};

/** Explicit sheet row for future CSV/JSON import (one ranked match). */
export type PdfSheetMatchRow = {
  matchIndex: number;
  mode: RankedMode;
  input: RankXpCalcInput;
  expectedDelta?: number;
  expectedCumXp?: number;
  expectedRank?: PlayerRankNo;
  expectedSubTier?: RankSubTier;
  expectedRankXp?: number;
};

function emptySnapshot(): RankLadderSnapshot {
  return {
    rank: PlayerRankNo.SALIK,
    subTier: RankSubTier.NONE,
    rankXp: 0,
    demotionShieldActive: false,
    duelWinStreak: 0,
    peakRankThisSeason: PlayerRankNo.SALIK,
    lastRankedMatchAt: null,
  };
}

/** Exact DD win count for N matches at the sheet win rate (deterministic, no RNG). */
export function isPdfSheetDuelWin(
  duelIndex: number,
  totalDuels: number,
  winRate: number,
): boolean {
  const targetWins = Math.round(totalDuels * winRate);
  return duelIndex < targetWins;
}

function runSeasonLoop(
  archetype: PlayerArchetype,
  knobs: PdfSheetReplayKnobs,
  config: RankConfigConstants,
  rows?: PdfSheetMatchRow[],
): SeasonSimResult {
  let state = emptySnapshot();
  let cumXp = 0;
  let ddWins = 0;
  let ddLosses = 0;
  let duelIndex = 0;
  let elimIndex = 0;
  const totalDuels = (MATCHES_PER_DAY - 2) * DAYS_PER_WEEK * 8;
  const rng = createRng(knobs.seed);
  const eventCounts: Record<string, number> = {};
  const weeks: WeekSnapshot[] = [];
  const matches: SeasonSimResult['matches'] = [];

  let weekStartCum = 0;
  let weekPromotes = 0;
  let weekDemotes = 0;
  let weekShields = 0;

  for (let week = 1; week <= 8; week++) {
    weekStartCum = cumXp;
    weekPromotes = 0;
    weekDemotes = 0;
    weekShields = 0;

    for (let day = 1; day <= DAYS_PER_WEEK; day++) {
      for (let slot = 0; slot < MATCHES_PER_DAY; slot++) {
        const mode = modeForDaySlot(slot);
        const row = rows?.[duelIndex + elimIndex];
        const input =
          row?.input ??
          /** Pure helper assembling input for downstream services. */
          buildPdfSheetInput(
            archetype,
            state,
            mode,
            duelIndex,
            elimIndex,
            totalDuels,
            rng,
            knobs,
          );

        if (mode === RankedMode.DRIFT_DUEL) duelIndex += 1;
        else elimIndex += 1;

        const breakdown = calculateRankXp(input, config);
        const delta = breakdown.total_rank_xp;

        let streakOpt: number | undefined;
        if (input.mode === RankedMode.DRIFT_DUEL) {
          streakOpt = duelStreakAfterMatch(
            input.outcome,
            input.exitKind ?? RankExitKind.NONE,
            state.duelWinStreak,
          );
          if (input.exitKind === RankExitKind.NONE) {
            if (input.outcome === RankMatchOutcome.WIN) ddWins += 1;
            else ddLosses += 1;
          }
        }

        const applied = applyRankXpDelta(state, delta, config, {
          duelWinStreakAfterMatch: streakOpt,
        });

        for (const e of applied.events) {
          eventCounts[e.type] = (eventCounts[e.type] ?? 0) + 1;
          if (
            e.type === RankProgressionEventType.FULL_RANK_PROMOTE ||
            e.type === RankProgressionEventType.SUB_TIER_PROMOTE
          ) {
            weekPromotes += 1;
          }
          if (
            e.type === RankProgressionEventType.FULL_RANK_DEMOTE ||
            e.type === RankProgressionEventType.SUB_TIER_DEMOTE
          ) {
            weekDemotes += 1;
          }
          if (e.type === RankProgressionEventType.SHIELD_ABSORB) {
            weekShields += 1;
          }
        }

        state = applied.state;
        cumXp += delta;

        matches.push({
          matchIndex: matches.length + 1,
          week,
          day,
          mode,
          rankXpDelta: delta,
          cumXp,
          rank: state.rank,
          subTier: state.subTier,
          rankXp: state.rankXp,
          demotionShieldActive: state.demotionShieldActive,
          duelWinStreak: state.duelWinStreak,
          events: applied.events.map((e) => e.type),
        });
      }
    }

    weeks.push({
      week,
      cumXp,
      rank: state.rank,
      subTier: state.subTier,
      rankXp: state.rankXp,
      weekGain: cumXp - weekStartCum,
      promotes: weekPromotes,
      demotes: weekDemotes,
      shields: weekShields,
    });
  }

  const ddPlayed = ddWins + ddLosses;
  return {
    archetype,
    seed: knobs.seed,
    matchesPlayed: matches.length,
    ddWins,
    ddLosses,
    ddWinRate: ddPlayed ? ddWins / ddPlayed : 0,
    cumXp,
    finalRank: state.rank,
    finalSubTier: state.subTier,
    finalRankXp: state.rankXp,
    eventCounts,
    weeks,
    matches,
  };
}

function mergePerf(
  archetype: PlayerArchetype,
  overrides?: Partial<PerfProfile>,
): PerfProfile {
  return { ...ARCHETYPE_PERF[archetype], ...overrides };
}

function buildPdfSheetInput(
  archetype: PlayerArchetype,
  state: RankLadderSnapshot,
  mode: RankedMode,
  duelIndex: number,
  elimIndex: number,
  totalDuels: number,
  rng: () => number,
  knobs: PdfSheetReplayKnobs,
): RankXpCalcInput {
  const perf = mergePerf(archetype, knobs.perfOverrides);
  const winRate = PDF_SEASON_TARGETS[archetype].ddWinRate;

  if (mode === RankedMode.DRIFT_DUEL) {
    const forceWin = isPdfSheetDuelWin(duelIndex, totalDuels, winRate);
    return buildDriftDuelInputDeterministic(
      state,
      perf,
      rng,
      archetype,
      forceWin,
      knobs.perfScale,
    );
  }

  return buildEliminationInputDeterministic(
    state,
    perf,
    rng,
    archetype,
    knobs.perfScale,
    knobs.forcedElimPosition,
  );
}

/**
 * Replays a full season using PDF sheet rules:
 * exact DD win schedule + deterministic perf profile (calibrated seed/scale).
 */
export function simulateSeasonFromPdfSheet(
  archetype: PlayerArchetype,
  config: RankConfigConstants = buildDefaultRankConfigPayload() as RankConfigConstants,
  overrides?: Partial<PdfSheetReplayKnobs>,
): SeasonSimResult {
  const knobs: PdfSheetReplayKnobs = {
    ...PDF_SHEET_REPLAY_CALIBRATION[archetype],
    ...overrides,
    perfOverrides: {
      ...PDF_SHEET_REPLAY_CALIBRATION[archetype].perfOverrides,
      ...overrides?.perfOverrides,
    },
  };

  return runSeasonLoop(archetype, knobs, config);
}

/**
 * Replays explicit sheet rows in order (for imported CSV/JSON match logs).
 */
export function replaySeasonFromSheetRows(
  archetype: PlayerArchetype,
  rows: PdfSheetMatchRow[],
  config: RankConfigConstants = buildDefaultRankConfigPayload() as RankConfigConstants,
): SeasonSimResult {
  const knobs = PDF_SHEET_REPLAY_CALIBRATION[archetype];
  return runSeasonLoop(archetype, knobs, config, rows);
}

export type PdfSheetSeasonEndCheck = {
  archetype: PlayerArchetype;
  pass: boolean;
  expected: (typeof PDF_SEASON_TARGETS)[PlayerArchetype];
  actual: {
    cumXp: number;
    finalRank: PlayerRankNo;
    finalSubTier: RankSubTier;
    finalRankXp: number;
    ddWinRate: number;
  };
  weekly: Array<{
    week: number;
    pass: boolean;
    expected: { cumXp: number; rank: PlayerRankNo; subTier: RankSubTier };
    actual: {
      cumXp: number;
      rank: PlayerRankNo;
      subTier: RankSubTier;
      rankXp: number;
    };
  }>;
};

/** Evaluate Pdf Sheet Season End (exported helper). */
export function evaluatePdfSheetSeasonEnd(
  result: SeasonSimResult,
  cumXpTolerance = 0.08,
): PdfSheetSeasonEndCheck {
  const expected = PDF_SEASON_TARGETS[result.archetype];
  const xpLo = expected.seasonEndCumXp * (1 - cumXpTolerance);
  const xpHi = expected.seasonEndCumXp * (1 + cumXpTolerance);

  const weekly = expected.weekly.map((w) => {
    const actualWeek = result.weeks.find((wk) => wk.week === w.week)!;
    const rankOk =
      actualWeek.rank === w.rank && actualWeek.subTier === w.subTier;
    const xpLoW = w.cumXp * (1 - cumXpTolerance);
    const xpHiW = w.cumXp * (1 + cumXpTolerance);
    const xpOk = actualWeek.cumXp >= xpLoW && actualWeek.cumXp <= xpHiW;
    return {
      week: w.week,
      pass: rankOk && xpOk,
      expected: { cumXp: w.cumXp, rank: w.rank, subTier: w.subTier },
      actual: {
        cumXp: actualWeek.cumXp,
        rank: actualWeek.rank,
        subTier: actualWeek.subTier,
        rankXp: actualWeek.rankXp,
      },
    };
  });

  const endRankOk =
    result.finalRank === expected.seasonEndRank &&
    result.finalSubTier === expected.seasonEndSubTier;
  const endXpOk = result.cumXp >= xpLo && result.cumXp <= xpHi;

  return {
    archetype: result.archetype,
    pass: endRankOk && endXpOk && weekly.every((w) => w.pass),
    expected,
    actual: {
      cumXp: result.cumXp,
      finalRank: result.finalRank,
      finalSubTier: result.finalSubTier,
      finalRankXp: result.finalRankXp,
      ddWinRate: result.ddWinRate,
    },
    weekly,
  };
}

/** Dev helper: grid-search seed + perfScale to minimize distance from PDF targets. */
export function calibratePdfSheetReplay(
  archetype: PlayerArchetype,
  seedRange = 500,
  scaleSteps = 40,
): { seed: number; perfScale: number; score: number; result: SeasonSimResult } {
  const target = PDF_SEASON_TARGETS[archetype];
  let best = {
    seed: 0,
    perfScale: 1,
    score: Number.POSITIVE_INFINITY,
    result: simulateSeasonFromPdfSheet(archetype, undefined, {
      seed: 0,
      perfScale: 1,
    }),
  };

  for (let seed = 1; seed <= seedRange; seed++) {
    for (let i = 0; i <= scaleSteps; i++) {
      const perfScale = 0.15 + (i / scaleSteps) * 0.85;
      const result = simulateSeasonFromPdfSheet(archetype, undefined, {
        seed,
        perfScale,
      });

      const rankPenalty =
        result.finalRank !== target.seasonEndRank ? 5000 : 0;
      const subPenalty =
        result.finalSubTier !== target.seasonEndSubTier ? 2000 : 0;
      const xpDelta = Math.abs(result.cumXp - target.seasonEndCumXp);
      let weeklyRankMiss = 0;
      for (const w of target.weekly) {
        const actual = result.weeks.find((wk) => wk.week === w.week)!;
        if (actual.rank !== w.rank || actual.subTier !== w.subTier) {
          weeklyRankMiss += 100;
        }
      }

      const score = rankPenalty + subPenalty + xpDelta + weeklyRankMiss;
      if (score < best.score) {
        best = { seed, perfScale, score, result };
      }
    }
  }

  return best;
}
