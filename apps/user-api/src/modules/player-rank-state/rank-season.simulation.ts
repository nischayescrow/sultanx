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
  EliminationLobbyPeer,
} from '../rank-config/types/rank-xp.types';
import { duelStreakAfterMatch } from './rank-match-evidence';

/** PDF3 Season I schedule: 5 DD + 2 EL / day · 5 days/week · 8 weeks. */
export const MATCHES_PER_DAY = 7;
export const DAYS_PER_WEEK = 5;
export const WEEKS_PER_SEASON = 8;
export const MATCHES_PER_WEEK = MATCHES_PER_DAY * DAYS_PER_WEEK; // 35
export const MATCHES_PER_SEASON = MATCHES_PER_WEEK * WEEKS_PER_SEASON; // 280

export type PlayerArchetype = 'good' | 'average' | 'bad';

/**
 * PDF3 weekly / season-end targets (cumulative season RankXP + display rank).
 * Cumulative XP = sum of match RankXP deltas (can go down on losses).
 */
export const PDF_SEASON_TARGETS: Record<
  PlayerArchetype,
  {
    ddWinRate: number;
    seasonEndCumXp: number;
    seasonEndRank: PlayerRankNo;
    seasonEndSubTier: RankSubTier;
    /** Soft band for Monte Carlo (± fraction of target XP). */
    xpTolerance: number;
    weekly: Array<{
      week: number;
      cumXp: number;
      rank: PlayerRankNo;
      subTier: RankSubTier;
    }>;
  }
> = {
  good: {
    ddWinRate: 0.7,
    seasonEndCumXp: 6467,
    seasonEndRank: PlayerRankNo.SULTAN_X,
    seasonEndSubTier: RankSubTier.NONE,
    xpTolerance: 0.35,
    weekly: [
      {
        week: 1,
        cumXp: 763,
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.III,
      },
      {
        week: 2,
        cumXp: 1344,
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.II,
      },
      {
        week: 3,
        cumXp: 2034,
        rank: PlayerRankNo.AMEER,
        subTier: RankSubTier.I,
      },
      {
        week: 4,
        cumXp: 4339,
        rank: PlayerRankNo.MALIK,
        subTier: RankSubTier.III,
      },
      {
        week: 5,
        cumXp: 4988,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
      },
      {
        week: 6,
        cumXp: 5587,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
      },
      {
        week: 7,
        cumXp: 6085,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
      },
      {
        week: 8,
        cumXp: 6467,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
      },
    ],
  },
  average: {
    ddWinRate: 0.52,
    seasonEndCumXp: 2182,
    seasonEndRank: PlayerRankNo.AMEER,
    seasonEndSubTier: RankSubTier.I,
    xpTolerance: 0.4,
    weekly: [
      {
        week: 1,
        cumXp: 260,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
      },
      { week: 2, cumXp: 496, rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
      {
        week: 3,
        cumXp: 748,
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.III,
      },
      {
        week: 4,
        cumXp: 1023,
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.I,
      },
      {
        week: 5,
        cumXp: 1323,
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.II,
      },
      {
        week: 6,
        cumXp: 1631,
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.III,
      },
      {
        week: 7,
        cumXp: 1921,
        rank: PlayerRankNo.AMEER,
        subTier: RankSubTier.I,
      },
      {
        week: 8,
        cumXp: 2182,
        rank: PlayerRankNo.AMEER,
        subTier: RankSubTier.I,
      },
    ],
  },
  bad: {
    ddWinRate: 0.38,
    seasonEndCumXp: 516,
    seasonEndRank: PlayerRankNo.SAQR,
    seasonEndSubTier: RankSubTier.II,
    xpTolerance: 0.55,
    weekly: [
      {
        week: 1,
        cumXp: 99,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
      },
      {
        week: 2,
        cumXp: 167,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
      },
      {
        week: 3,
        cumXp: 247,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
      },
      { week: 4, cumXp: 330, rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
      { week: 5, cumXp: 389, rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
      { week: 6, cumXp: 441, rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
      { week: 7, cumXp: 479, rank: PlayerRankNo.SAQR, subTier: RankSubTier.I },
      { week: 8, cumXp: 516, rank: PlayerRankNo.SAQR, subTier: RankSubTier.II },
    ],
  },
};

/** Mulberry32 — deterministic, fast, enough for season sims. */
export function createRng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick Opponent Rank (exported helper). */
export function pickOpponentRank(
  playerRank: PlayerRankNo,
  rng: () => number,
  archetype: PlayerArchetype,
): PlayerRankNo {
  const roll = rng();
  // Good players farm slightly lower ranks more often (PDF anti-farm ×0.7/×0.85).
  if (archetype === 'good') {
    if (roll < 0.35) return playerRank;
    if (roll < 0.65) {
      return Math.min(PlayerRankNo.SALIK, playerRank + 1) as PlayerRankNo;
    }
    if (roll < 0.85) {
      return Math.min(PlayerRankNo.SALIK, playerRank + 2) as PlayerRankNo;
    }
    if (roll < 0.95) {
      return Math.max(PlayerRankNo.SULTAN_X, playerRank - 1) as PlayerRankNo;
    }
    return Math.max(PlayerRankNo.SULTAN_X, playerRank - 2) as PlayerRankNo;
  }
  // Prefer same / ±1 full rank.
  if (roll < 0.45) return playerRank;
  if (roll < 0.7) {
    return Math.max(PlayerRankNo.SULTAN_X, playerRank - 1) as PlayerRankNo;
  }
  if (roll < 0.9) {
    return Math.min(PlayerRankNo.SALIK, playerRank + 1) as PlayerRankNo;
  }
  if (roll < 0.95) {
    return Math.max(PlayerRankNo.SULTAN_X, playerRank - 2) as PlayerRankNo;
  }
  return Math.min(PlayerRankNo.SALIK, playerRank + 2) as PlayerRankNo;
}

export type PerfProfile = {
  /** Chance of DD win. */
  ddWinRate: number;
  /** Mean player DP; opponent = player / ratio. */
  dpMean: number;
  dpSpread: number;
  eliteMean: number;
  speedMean: number;
  /** Elimination placement mean (1 best). */
  elimPlaceMean: number;
  quitRate: number;
};

export type ArchetypePerfProfile = PerfProfile;

export const ARCHETYPE_PERF: Record<PlayerArchetype, PerfProfile> = {
  // Tuned toward PDF3 avg RankXP/match (~23 / ~8 / ~2), not spreadsheet DP+10.
  good: {
    ddWinRate: 0.7,
    dpMean: 8500,
    dpSpread: 2000,
    eliteMean: 4200,
    speedMean: 128,
    elimPlaceMean: 2.4,
    quitRate: 0.008,
  },
  average: {
    ddWinRate: 0.52,
    dpMean: 5200,
    dpSpread: 1800,
    eliteMean: 2200,
    speedMean: 112,
    elimPlaceMean: 3.7,
    quitRate: 0.02,
  },
  bad: {
    ddWinRate: 0.38,
    dpMean: 3200,
    dpSpread: 1400,
    eliteMean: 1200,
    speedMean: 98,
    elimPlaceMean: 5.0,
    quitRate: 0.04,
  },
};

function clamp(n: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, n));
}

function gauss(rng: () => number, mean: number, spread: number) {
  // Box-Muller
  const u = Math.max(1e-9, rng());
  const v = Math.max(1e-9, rng());
  const z = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  return mean + z * spread;
}

export type SimulatedMatchRow = {
  matchIndex: number; // 1..280
  week: number;
  day: number;
  mode: RankedMode;
  rankXpDelta: number;
  cumXp: number;
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  demotionShieldActive: boolean;
  duelWinStreak: number;
  events: RankProgressionEventType[];
};

export type WeekSnapshot = {
  week: number;
  cumXp: number;
  rank: PlayerRankNo;
  subTier: RankSubTier;
  rankXp: number;
  weekGain: number;
  promotes: number;
  demotes: number;
  shields: number;
};

export type SeasonSimResult = {
  archetype: PlayerArchetype;
  seed: number;
  matchesPlayed: number;
  ddWins: number;
  ddLosses: number;
  ddWinRate: number;
  cumXp: number;
  finalRank: PlayerRankNo;
  finalSubTier: RankSubTier;
  finalRankXp: number;
  eventCounts: Record<string, number>;
  weeks: WeekSnapshot[];
  matches: SimulatedMatchRow[];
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

function buildDriftDuelInput(
  state: RankLadderSnapshot,
  perf: PerfProfile,
  rng: () => number,
  archetype: PlayerArchetype,
): RankXpCalcInput {
  const quit = rng() < perf.quitRate;
  const win = rng() < perf.ddWinRate;
  const playerDp = Math.max(
    500,
    Math.round(gauss(rng, perf.dpMean, perf.dpSpread)),
  );
  // Opponent DP relative to outcome (wins often dominate; losses often behind).
  const ratio = win ? 1.05 + rng() * 0.45 : 0.55 + rng() * 0.45;
  const opponentDp = Math.max(500, Math.round(playerDp / ratio));
  const elite = Math.max(
    0,
    Math.round(gauss(rng, perf.eliteMean, perf.eliteMean * 0.35)),
  );
  const speed = clamp(Math.round(gauss(rng, perf.speedMean, 18)), 60, 220);

  return {
    mode: RankedMode.DRIFT_DUEL,
    outcome: win ? RankMatchOutcome.WIN : RankMatchOutcome.LOSS,
    playerRank: state.rank,
    opponentRank: pickOpponentRank(state.rank, rng, archetype),
    playerDriftScore: playerDp,
    opponentDriftScore: opponentDp,
    highestSingleDriftScore: elite,
    topSpeedKmh: speed,
    duelWinStreakBeforeMatch: state.duelWinStreak,
    exitKind: quit ? RankExitKind.QUIT : RankExitKind.NONE,
  };
}

function buildEliminationInput(
  state: RankLadderSnapshot,
  perf: PerfProfile,
  rng: () => number,
  archetype: PlayerArchetype,
): RankXpCalcInput {
  const lobbySize = 6;
  const placeRaw = Math.round(gauss(rng, perf.elimPlaceMean, 1.1));
  const position = clamp(placeRaw, 1, lobbySize);
  const playerDp = Math.max(
    500,
    Math.round(gauss(rng, perf.dpMean, perf.dpSpread)),
  );
  const elite = Math.max(
    0,
    Math.round(gauss(rng, perf.eliteMean * 0.9, perf.eliteMean * 0.3)),
  );
  const speed = clamp(Math.round(gauss(rng, perf.speedMean, 15)), 60, 220);
  const peers: any[] = [];
  for (let p = 1; p <= lobbySize; p++) {
    if (p === position) continue;
    peers.push({
      userId: `peer-${p}`,
      rank: pickOpponentRank(state.rank, rng, archetype),
      driftScore: Math.max(
        300,
        Math.round(gauss(rng, perf.dpMean * 0.95, perf.dpSpread)),
      ),
      position: p,
      outlastedByPlayer: p > position,
    });
  }
  const quit = rng() < perf.quitRate;
  return {
    mode: RankedMode.ELIMINATION,
    position,
    lobbySize,
    playerDriftScore: playerDp,
    highestSingleDriftScore: elite,
    topSpeedKmh: speed,
    reachedFinal3: position <= 3,
    playerRank: state.rank,
    peers,
    quitAfterFinal3: quit ? position <= 3 : undefined,
    exitKind: quit ? RankExitKind.QUIT : RankExitKind.NONE,
  };
}

/** Day pattern: DD DD DD DD DD EL EL (matches PDF schedule). */
export function modeForDaySlot(slot: number): RankedMode {
  return slot < 5 ? RankedMode.DRIFT_DUEL : RankedMode.ELIMINATION;
}

/** Deterministic duel input with optional forced outcome (sheet win schedule). */
export function buildDriftDuelInputDeterministic(
  state: RankLadderSnapshot,
  perf: PerfProfile,
  rng: () => number,
  archetype: PlayerArchetype,
  forceWin?: boolean,
  perfScale = 1,
): RankXpCalcInput {
  const scaledMean = (n: number) => n * perfScale;
  const scaledSpread = (n: number) => n * perfScale;
  const quit = rng() < perf.quitRate;
  const win = forceWin ?? rng() < perf.ddWinRate;
  const playerDp = Math.max(
    500,
    Math.round(gauss(rng, scaledMean(perf.dpMean), scaledSpread(perf.dpSpread))),
  );
  const ratio = win ? 1.05 + rng() * 0.45 : 0.55 + rng() * 0.45;
  const opponentDp = Math.max(500, Math.round(playerDp / ratio));
  const elite = Math.max(
    0,
    Math.round(
      gauss(rng, scaledMean(perf.eliteMean), scaledMean(perf.eliteMean) * 0.35),
    ),
  );
  const speed = clamp(
    Math.round(gauss(rng, scaledMean(perf.speedMean), 18 * perfScale)),
    60,
    220,
  );

  return {
    mode: RankedMode.DRIFT_DUEL,
    outcome: win ? RankMatchOutcome.WIN : RankMatchOutcome.LOSS,
    playerRank: state.rank,
    opponentRank: pickOpponentRank(state.rank, rng, archetype),
    playerDriftScore: playerDp,
    opponentDriftScore: opponentDp,
    highestSingleDriftScore: elite,
    topSpeedKmh: speed,
    duelWinStreakBeforeMatch: state.duelWinStreak,
    exitKind: quit ? RankExitKind.QUIT : RankExitKind.NONE,
  };
}

/** Deterministic elimination input (Gaussian perf profile, no forced placement). */
export function buildEliminationInputDeterministic(
  state: RankLadderSnapshot,
  perf: PerfProfile,
  rng: () => number,
  archetype: PlayerArchetype,
  perfScale = 1,
  forcedPosition?: number,
): RankXpCalcInput {
  const scaledMean = (n: number) => n * perfScale;
  const scaledSpread = (n: number) => n * perfScale;
  const lobbySize = 6;
  const placeRaw = Math.round(
    gauss(rng, perf.elimPlaceMean, 1.1 / Math.sqrt(perfScale)),
  );
  const position = clamp(
    forcedPosition ?? placeRaw,
    1,
    lobbySize,
  );
  const playerDp = Math.max(
    500,
    Math.round(gauss(rng, scaledMean(perf.dpMean), scaledSpread(perf.dpSpread))),
  );
  const elite = Math.max(
    0,
    Math.round(
      gauss(
        rng,
        /** Scaled Mean. */
        scaledMean(perf.eliteMean) * 0.9,
        /** Scaled Mean. */
        scaledMean(perf.eliteMean) * 0.3,
      ),
    ),
  );
  const speed = clamp(
    Math.round(gauss(rng, scaledMean(perf.speedMean), 15 * perfScale)),
    60,
    220,
  );
  const peers: EliminationLobbyPeer[] = [];
  for (let p = 1; p <= lobbySize; p++) {
    if (p === position) continue;
    peers.push({
      userId: `peer-${p}`,
      rank: pickOpponentRank(state.rank, rng, archetype),
      driftScore: Math.max(
        300,
        Math.round(gauss(rng, scaledMean(perf.dpMean) * 0.95, scaledSpread(perf.dpSpread))),
      ),
      position: p,
      outlastedByPlayer: p > position,
    });
  }
  const quit = rng() < perf.quitRate;
  return {
    mode: RankedMode.ELIMINATION,
    position,
    lobbySize,
    playerDriftScore: playerDp,
    highestSingleDriftScore: elite,
    topSpeedKmh: speed,
    reachedFinal3: position <= 3,
    playerRank: state.rank,
    peers,
    quitAfterFinal3: quit ? position <= 3 : undefined,
    exitKind: quit ? RankExitKind.QUIT : RankExitKind.NONE,
  };
}

/**
 * Simulate one full Season I (280 ranked matches) for an archetype.
 * Pure: calculator + progression engine only (no Mongo/Redis).
 */
export function simulateSeason(
  archetype: PlayerArchetype,
  seed: number,
  config: RankConfigConstants = buildDefaultRankConfigPayload() as RankConfigConstants,
): SeasonSimResult {
  const rng = createRng(seed);
  const perf = ARCHETYPE_PERF[archetype];
  let state = emptySnapshot();
  let cumXp = 0;
  let ddWins = 0;
  let ddLosses = 0;
  const eventCounts: Record<string, number> = {};
  const matches: SimulatedMatchRow[] = [];
  const weeks: WeekSnapshot[] = [];

  let weekStartCum = 0;
  let weekPromotes = 0;
  let weekDemotes = 0;
  let weekShields = 0;

  for (let week = 1; week <= WEEKS_PER_SEASON; week++) {
    weekStartCum = cumXp;
    weekPromotes = 0;
    weekDemotes = 0;
    weekShields = 0;

    for (let day = 1; day <= DAYS_PER_WEEK; day++) {
      for (let slot = 0; slot < MATCHES_PER_DAY; slot++) {
        const matchIndex = matches.length + 1;
        const mode = modeForDaySlot(slot);
        const input =
          mode === RankedMode.DRIFT_DUEL
            ? buildDriftDuelInput(state, perf, rng, archetype)
            : buildEliminationInput(state, perf, rng, archetype);

        const breakdown = calculateRankXp(input, config);
        const delta = breakdown.total_rank_xp;

        let streakOpt: number | undefined;
        if (
          mode === RankedMode.DRIFT_DUEL &&
          input.mode === RankedMode.DRIFT_DUEL
        ) {
          const outcome = input.outcome;
          const exit = input.exitKind ?? RankExitKind.NONE;
          streakOpt = duelStreakAfterMatch(outcome, exit, state.duelWinStreak);
          if (exit === RankExitKind.NONE) {
            if (outcome === RankMatchOutcome.WIN) ddWins += 1;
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
          matchIndex,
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
    seed,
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

/** Prestige: lower PlayerRankNo is higher. */
export function rankAtLeastAsHigh(
  actual: PlayerRankNo,
  expectedMin: PlayerRankNo,
): boolean {
  return actual <= expectedMin;
}

/** Evaluate Season Against Pdf (exported helper). */
export function evaluateSeasonAgainstPdf(result: SeasonSimResult): {
  pass: boolean;
  checks: Array<{ name: string; pass: boolean; detail: string }>;
} {
  const target = PDF_SEASON_TARGETS[result.archetype];
  const checks: Array<{ name: string; pass: boolean; detail: string }> = [];

  const matchCountOk = result.matchesPlayed === MATCHES_PER_SEASON;
  checks.push({
    name: '280 ranked matches',
    pass: matchCountOk,
    detail: `${result.matchesPlayed}/${MATCHES_PER_SEASON}`,
  });

  const wrDelta = Math.abs(result.ddWinRate - target.ddWinRate);
  const wrOk = wrDelta <= 0.12;
  checks.push({
    name: `DD win rate ~${(target.ddWinRate * 100).toFixed(0)}%`,
    pass: wrOk,
    detail: `${(result.ddWinRate * 100).toFixed(1)}% (Δ ${(wrDelta * 100).toFixed(1)}pp)`,
  });

  // Rank floor for Good/Average only (Bad may end Salik or Saqr).
  if (result.archetype !== 'bad') {
    const rankOk = rankAtLeastAsHigh(result.finalRank, target.seasonEndRank);
    checks.push({
      name: `season-end rank ≥ ${PlayerRankNo[target.seasonEndRank]}`,
      pass: rankOk,
      detail:
        `${PlayerRankNo[result.finalRank]} ${result.finalSubTier || ''}`.trim(),
    });
  }

  if (result.archetype === 'good') {
    const sultanOk = result.finalRank === PlayerRankNo.SULTAN_X;
    checks.push({
      name: 'Good reaches Sultan X',
      pass: sultanOk,
      detail: PlayerRankNo[result.finalRank],
    });
  }
  if (result.archetype === 'average') {
    const ok = result.finalRank <= PlayerRankNo.FURSAN;
    checks.push({
      name: 'Average reaches Fursan+',
      pass: ok,
      detail: PlayerRankNo[result.finalRank],
    });
  }
  if (result.archetype === 'bad') {
    // Cap: may touch Fursan occasionally; must not reach Ameer+.
    const ok = result.finalRank >= PlayerRankNo.FURSAN;
    checks.push({
      name: 'Bad stays Fursan or below',
      pass: ok,
      detail: PlayerRankNo[result.finalRank],
    });
  }

  // XP band is informational calibration vs PDF spreadsheet (engine may run hotter/cooler).
  const lo = target.seasonEndCumXp * (1 - target.xpTolerance);
  const hi = target.seasonEndCumXp * (1 + target.xpTolerance);
  const xpOk = result.cumXp >= lo && result.cumXp <= hi;
  checks.push({
    name: `cum XP in PDF band [${Math.round(lo)}…${Math.round(hi)}]`,
    pass: xpOk,
    detail: `${result.cumXp} (PDF ${target.seasonEndCumXp})`,
  });

  // Primary gate: match count + rank trajectory. XP band is soft (not required for pass).
  const hard = checks.filter((c) => !c.name.startsWith('cum XP'));
  return { pass: hard.every((c) => c.pass), checks };
}

export type MultiRunReport = {
  archetype: PlayerArchetype;
  runs: number;
  passCount: number;
  passRate: number;
  avgCumXp: number;
  avgFinalRank: number;
  avgDdWinRate: number;
  pdfTarget: (typeof PDF_SEASON_TARGETS)[PlayerArchetype];
  sample: SeasonSimResult;
  checkFailRates: Record<string, number>;
};

/** Run Multi Season Report (exported helper). */
export function runMultiSeasonReport(
  archetype: PlayerArchetype,
  runs: number,
  baseSeed: number,
): MultiRunReport {
  const results: SeasonSimResult[] = [];
  const failCounts: Record<string, number> = {};
  let passCount = 0;

  for (let i = 0; i < runs; i++) {
    const sim = simulateSeason(archetype, baseSeed + i * 9973);
    results.push(sim);
    const ev = evaluateSeasonAgainstPdf(sim);
    if (ev.pass) passCount += 1;
    for (const c of ev.checks) {
      if (!c.pass) failCounts[c.name] = (failCounts[c.name] ?? 0) + 1;
    }
  }

  const avgCumXp =
    results.reduce((s, r) => s + r.cumXp, 0) / Math.max(1, results.length);
  const avgFinalRank =
    results.reduce((s, r) => s + r.finalRank, 0) / Math.max(1, results.length);
  const avgDdWinRate =
    results.reduce((s, r) => s + r.ddWinRate, 0) / Math.max(1, results.length);

  const checkFailRates: Record<string, number> = {};
  for (const [k, v] of Object.entries(failCounts)) {
    checkFailRates[k] = v / runs;
  }

  // Pick median-by-cumXp as sample
  const sorted = [...results].sort((a, b) => a.cumXp - b.cumXp);
  const sample = sorted[Math.floor(sorted.length / 2)];

  return {
    archetype,
    runs,
    passCount,
    passRate: passCount / runs,
    avgCumXp,
    avgFinalRank,
    avgDdWinRate,
    pdfTarget: PDF_SEASON_TARGETS[archetype],
    sample,
    checkFailRates,
  };
}
