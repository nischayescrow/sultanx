import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  DriftDuelRankXpConfig,
  EliminationRankXpConfig,
  RankEliteDriftTier,
  RankInputCaps,
  RankLowRankCushion,
  RankSpeedBonusTier,
  RankWinStreakTier,
} from './schemas/rank-config.schema';
import { DEFAULT_LOW_RANK_CUSHION } from './defaults/default-rank-config';
import { RankConfigConstants } from './types/rank-config.types';
import {
  DriftDuelRankXpBreakdown,
  DriftDuelRankXpInput,
  EliminationLobbyPeer,
  EliminationRankXpBreakdown,
  EliminationRankXpInput,
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
  RankXpCalcInput,
  RankXpCalcResult,
} from './types/rank-xp.types';

/**
 * Keeps a number inside [min, max].
 * Used so client-sent drift/speed values cannot explode RankXP via huge inputs.
 */
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * Rounds half up to whole RankXP (Handoff #14), e.g. 25 × 0.7 = 17.5 → 18,
 * −8 × 1.2 = −9.6 → −10. Applied after base × rank-diff multiplier.
 */
export function roundXp(value: number): number {
  return Math.floor(value + 0.5);
}

/** Cushion settings, falling back to Rank_Algorithm rule 5 on old documents. */
function lowRankCushion(config: RankConfigConstants): RankLowRankCushion {
  return config.lowRankCushion ?? DEFAULT_LOW_RANK_CUSHION;
}

/**
 * Salik/Saqr cushion (Rank_Algorithm rule 5): a Duel loss base of −8 and no
 * DP penalties.
 */
export function isCushionRank(
  rank: PlayerRankNo,
  config: RankConfigConstants,
): boolean {
  return lowRankCushion(config).ranks.includes(rank);
}

/**
 * Picks elite single-drift bonus XP from config tiers (highest matching minScore).
 * Higher peak single-drift score unlocks a better tier; 0 if below all thresholds.
 */
function pickEliteXp(score: number, tiers: RankEliteDriftTier[]): number {
  const sorted = [...tiers].sort((a, b) => b.minScore - a.minScore);
  for (const tier of sorted) {
    if (score >= tier.minScore) return tier.xp;
  }
  return 0;
}

/**
 * Picks top-speed bonus XP from config tiers (highest matching minKmh).
 * Rewards high top speed in the match; returns 0 if under every tier.
 */
function pickSpeedXp(speedKmh: number, tiers: RankSpeedBonusTier[]): number {
  const sorted = [...tiers].sort((a, b) => b.minKmh - a.minKmh);
  for (const tier of sorted) {
    if (speedKmh >= tier.minKmh) return tier.xp;
  }
  return 0;
}

/**
 * Picks Drift Duel win-streak bonus for the post-match streak count.
 * Takes the best tier whose minWins the streak meets (capped by config tiers).
 */
function pickWinStreakXp(streak: number, tiers: RankWinStreakTier[]): number {
  if (streak < 1 || !tiers?.length) return 0;
  let best = 0;
  for (const tier of tiers) {
    if (streak >= tier.minWins && tier.xp > best) best = tier.xp;
  }
  return best;
}

/**
 * Full-rank gap between player and opponent using PlayerRankNo enum.
 * Positive = opponent is higher prestige (lower enum); e.g. Saqr vs Ameer → +2.
 * Used for duel multipliers and elimination outlast rank checks.
 */
export function fullRankDelta(
  playerRank: PlayerRankNo,
  opponentRank: PlayerRankNo,
): number {
  return playerRank - opponentRank;
}

/**
 * Drift Duel multiplier on base win/loss/draw XP from full-rank difference.
 * Wins vs higher ranks pay more; wins vs lower (farming) pay less; losses vs
 * lower ranks hurt more. A loss to a higher rank uses `lossVs*HigherMult`
 * (gap G-02, default 1.0). Draws always use the same-rank multiplier.
 */
export function calcDriftDuelRankDiffMultiplier(
  outcome: RankMatchOutcome,
  playerRank: PlayerRankNo,
  opponentRank: PlayerRankNo,
  cfg: DriftDuelRankXpConfig,
): number {
  const delta = fullRankDelta(playerRank, opponentRank);

  if (outcome === RankMatchOutcome.WIN) {
    if (delta >= 2) return cfg.winVs2PlusHigherMult;
    if (delta === 1) return cfg.winVs1HigherMult;
    if (delta === 0) return cfg.sameRankMult;
    if (delta === -1) return cfg.winVs1LowerMult;
    return cfg.winVs2PlusLowerMult; // delta <= -2
  }

  if (outcome === RankMatchOutcome.LOSS) {
    if (delta === 0) return cfg.sameRankMult;
    if (delta === -1) return cfg.lossVs1LowerMult; // lost to 1 lower
    if (delta <= -2) return cfg.lossVs2PlusLowerMult;
    if (delta === 1) return cfg.lossVs1HigherMult ?? cfg.sameRankMult;
    return cfg.lossVs2PlusHigherMult ?? cfg.sameRankMult; // delta >= 2
  }

  return cfg.sameRankMult; // DRAW
}

/**
 * Drift Points performance bonus/penalty from playerDp ÷ opponentDp.
 * Dominance / edge / matched / behind / dominated map to config XP values.
 * Handles opponentDp ≤ 0 so ratio math never divides by zero.
 */
export function calcDriftPointsPerformanceXp(
  playerDp: number,
  opponentDp: number,
  cfg: DriftDuelRankXpConfig,
): number {
  if (opponentDp <= 0) {
    return playerDp > 0 ? cfg.dpDominanceXp : cfg.dpMatchedXp;
  }
  const ratio = playerDp / opponentDp;
  if (ratio >= cfg.dpDominanceMinRatio) return cfg.dpDominanceXp;
  if (ratio >= cfg.dpEdgeMinRatio) return cfg.dpEdgeXp;
  if (ratio >= cfg.dpMatchedMinRatio) return cfg.dpMatchedXp;
  if (ratio >= cfg.dpBehindMinRatio) return cfg.dpBehindXp;
  return cfg.dpDominatedXp;
}

/**
 * Clamps shared match inputs (DP, elite single, speed) to config caps.
 * Shared by Drift Duel and Elimination so both modes sanitize the same fields.
 */
function clampSharedInputs(
  caps: RankInputCaps,
  driftScore: number,
  highestSingle: number,
  speedKmh: number,
) {
  return {
    driftScore: clamp(driftScore, 0, caps.maxDriftScore),
    highestSingle: clamp(highestSingle, 0, caps.maxHighestSingleDriftScore),
    speedKmh: clamp(speedKmh, 0, caps.maxSpeedKmh),
  };
}

/**
 * Full Drift Duel RankXP breakdown for one settled match.
 * Quit/disconnect override all bonuses with a flat penalty; otherwise
 * total = (base × rank mult) + DP + elite + speed + win-streak.
 */
export function calculateDriftDuelRankXp(
  raw: DriftDuelRankXpInput,
  config: RankConfigConstants,
): DriftDuelRankXpBreakdown {
  const cfg = config.driftDuel;
  const exitKind = raw.exitKind ?? RankExitKind.NONE;

  if (exitKind === RankExitKind.QUIT) {
    return {
      mode: RankedMode.DRIFT_DUEL,
      overridden: true,
      exitKind,
      base_result_xp: 0,
      rank_diff_multiplier: 1,
      base_after_multiplier: 0,
      dp_bonus_xp: 0,
      elite_single_drift_xp: 0,
      speed_bonus_xp: 0,
      win_streak_xp: 0,
      total_rank_xp: cfg.quitPenaltyXp,
    };
  }

  if (exitKind === RankExitKind.DISCONNECT) {
    return {
      mode: RankedMode.DRIFT_DUEL,
      overridden: true,
      exitKind,
      base_result_xp: 0,
      rank_diff_multiplier: 1,
      base_after_multiplier: 0,
      dp_bonus_xp: 0,
      elite_single_drift_xp: 0,
      speed_bonus_xp: 0,
      win_streak_xp: 0,
      total_rank_xp: cfg.disconnectPenaltyXp,
    };
  }

  const { driftScore, highestSingle, speedKmh } = clampSharedInputs(
    config.inputCaps,
    raw.playerDriftScore,
    raw.highestSingleDriftScore,
    raw.topSpeedKmh,
  );

  const opponentDp = clamp(
    raw.opponentDriftScore,
    0,
    config.inputCaps.maxDriftScore,
  );

  const cushion = isCushionRank(raw.playerRank, config);

  let base_result_xp = 0;
  switch (raw.outcome) {
    case RankMatchOutcome.WIN:
      base_result_xp = cfg.winBaseXp;
      break;
    case RankMatchOutcome.LOSS:
      base_result_xp = cushion
        ? lowRankCushion(config).duelLossBaseXp
        : cfg.lossBaseXp;
      break;
    case RankMatchOutcome.DRAW:
      base_result_xp = cfg.drawBaseXp;
      break;
  }

  const rank_diff_multiplier = calcDriftDuelRankDiffMultiplier(
    raw.outcome,
    raw.playerRank,
    raw.opponentRank,
    cfg,
  );
  const base_after_multiplier = roundXp(base_result_xp * rank_diff_multiplier);

  const dpXp = calcDriftPointsPerformanceXp(driftScore, opponentDp, cfg);
  // Cushion: DP Behind / Dominated do not apply in Salik and Saqr.
  const dp_bonus_xp = cushion ? Math.max(0, dpXp) : dpXp;
  const elite_single_drift_xp = pickEliteXp(
    highestSingle,
    cfg.eliteSingleDriftTiers,
  );
  const speed_bonus_xp = pickSpeedXp(speedKmh, cfg.speedBonusTiers);

  // Streak bonus uses consecutive wins including this match if it was a win.
  const streakAfter =
    raw.outcome === RankMatchOutcome.WIN
      ? Math.max(0, Math.floor(raw.duelWinStreakBeforeMatch)) + 1
      : 0;
  const win_streak_xp =
    raw.outcome === RankMatchOutcome.WIN
      ? pickWinStreakXp(streakAfter, cfg.winStreakTiers)
      : 0;

  const total_rank_xp =
    base_after_multiplier +
    dp_bonus_xp +
    elite_single_drift_xp +
    speed_bonus_xp +
    win_streak_xp;

  return {
    mode: RankedMode.DRIFT_DUEL,
    overridden: false,
    exitKind,
    base_result_xp,
    rank_diff_multiplier,
    base_after_multiplier,
    dp_bonus_xp,
    elite_single_drift_xp,
    speed_bonus_xp,
    win_streak_xp,
    total_rank_xp,
  };
}

/**
 * Maps Elimination finish place (1 = best) to placement RankXP from config.
 * Uses the placement table when present; otherwise last-place XP for place ≥7
 * or finishing last in the lobby.
 */
export function calcEliminationPlacementXp(
  position: number,
  lobbySize: number,
  cfg: EliminationRankXpConfig,
): number {
  const place = Math.max(1, Math.floor(position));
  const size = Math.max(place, Math.floor(lobbySize));
  const fromTable = cfg.placementXp.find((p) => p.place === place);
  if (fromTable) return fromTable.xp;
  if (place >= 7 || place === size) return cfg.lastPlaceXp;
  return cfg.lastPlaceXp;
}

/**
 * Elimination DP standing bonus from the player's DP rank in the lobby (not
 * finish place). DP rank r (1 = highest; ties share the better rank) of n:
 * top 25 % when r/n ≤ 0.25, top 50 % when r/n ≤ 0.5, bottom 25 % when
 * (n−r+1)/n ≤ 0.25, else bottom 50 %. For 5 players: [+8, +3, 0, 0, −5], so
 * "Top 25 %" is 1st place only (Handoff #14). `dpPositionXpByRank` overrides
 * the table when set (gap G-03).
 */
export function calcEliminationDpPositionXp(
  playerDp: number,
  peers: EliminationLobbyPeer[],
  cfg: EliminationRankXpConfig,
): number {
  const n = peers.length + 1;
  const r = 1 + peers.filter((p) => p.driftScore > playerDp).length;

  const byRank = cfg.dpPositionXpByRank;
  if (byRank?.length) {
    return byRank[Math.min(r, byRank.length) - 1];
  }

  if (r / n <= 0.25) return cfg.dpTop25Xp;
  if (r / n <= 0.5) return cfg.dpTop50Xp;
  if ((n - r + 1) / n <= 0.25) return cfg.dpBottom25Xp;
  return cfg.dpBottom50Xp;
}

/**
 * Outlast bonuses for peers the player eliminated (survived longer than).
 * Higher-prestige and same-rank outlasts award XP separately, each capped
 * by config max so a full lobby cannot farm unlimited outlast XP.
 */
export function calcOutlastBonuses(
  playerRank: PlayerRankNo,
  peers: EliminationLobbyPeer[],
  cfg: EliminationRankXpConfig,
): { higher: number; same: number } {
  let higherCount = 0;
  let sameCount = 0;
  for (const peer of peers) {
    if (!peer.outlastedByPlayer) continue;
    const delta = fullRankDelta(playerRank, peer.rank);
    if (delta > 0)
      higherCount += 1; // peer higher prestige
    else if (delta === 0) sameCount += 1;
  }
  const higher = Math.min(
    higherCount * cfg.outlastHigherRankXp,
    cfg.outlastHigherRankMaxXp,
  );
  const same = Math.min(
    sameCount * cfg.outlastSameRankXp,
    cfg.outlastSameRankMaxXp,
  );
  return { higher, same };
}

/**
 * Full Elimination RankXP breakdown for one settled match.
 * Quit (pre/post Final-3) and disconnect override with flat penalties; else
 * sums placement + DP standing + elite + speed + Final-3 + outlast bonuses.
 */
export function calculateEliminationRankXp(
  raw: EliminationRankXpInput,
  config: RankConfigConstants,
): EliminationRankXpBreakdown {
  const cfg = config.elimination;
  const exitKind = raw.exitKind ?? RankExitKind.NONE;

  if (exitKind === RankExitKind.QUIT) {
    const quitXp = raw.quitAfterFinal3
      ? cfg.quitPostFinal3Xp
      : cfg.quitPreFinal3Xp;
    return {
      mode: RankedMode.ELIMINATION,
      overridden: true,
      exitKind,
      placement_xp: 0,
      dp_position_xp: 0,
      elite_single_drift_xp: 0,
      speed_bonus_xp: 0,
      final3_survival_xp: 0,
      outlast_higher_xp: 0,
      outlast_same_xp: 0,
      total_rank_xp: quitXp,
    };
  }

  if (exitKind === RankExitKind.DISCONNECT) {
    return {
      mode: RankedMode.ELIMINATION,
      overridden: true,
      exitKind,
      placement_xp: 0,
      dp_position_xp: 0,
      elite_single_drift_xp: 0,
      speed_bonus_xp: 0,
      final3_survival_xp: 0,
      outlast_higher_xp: 0,
      outlast_same_xp: 0,
      total_rank_xp: cfg.disconnectPenaltyXp,
    };
  }

  const { driftScore, highestSingle, speedKmh } = clampSharedInputs(
    config.inputCaps,
    raw.playerDriftScore,
    raw.highestSingleDriftScore,
    raw.topSpeedKmh,
  );

  const placement_xp = calcEliminationPlacementXp(
    raw.position,
    raw.lobbySize,
    cfg,
  );
  const dpXp = calcEliminationDpPositionXp(driftScore, raw.peers ?? [], cfg);
  // Cushion: Bottom 25 % does not apply in Salik and Saqr.
  const dp_position_xp = isCushionRank(raw.playerRank, config)
    ? Math.max(0, dpXp)
    : dpXp;
  const elite_single_drift_xp = pickEliteXp(
    highestSingle,
    cfg.eliteSingleDriftTiers,
  );
  const speed_bonus_xp = pickSpeedXp(speedKmh, cfg.speedBonusTiers);
  const final3_survival_xp = raw.reachedFinal3 ? cfg.final3SurvivalXp : 0;
  const outlast = calcOutlastBonuses(raw.playerRank, raw.peers ?? [], cfg);

  const total_rank_xp =
    placement_xp +
    dp_position_xp +
    elite_single_drift_xp +
    speed_bonus_xp +
    final3_survival_xp +
    outlast.higher +
    outlast.same;

  return {
    mode: RankedMode.ELIMINATION,
    overridden: false,
    exitKind,
    placement_xp,
    dp_position_xp,
    elite_single_drift_xp,
    speed_bonus_xp,
    final3_survival_xp,
    outlast_higher_xp: outlast.higher,
    outlast_same_xp: outlast.same,
    total_rank_xp,
  };
}

/**
 * Public entry for RankXP: routes by mode to duel or elimination calculator.
 * Pure function (no DB) — Nest `RankXpCalculatorService` wraps this for settle.
 */
export function calculateRankXp(
  raw: RankXpCalcInput,
  config: RankConfigConstants,
): RankXpCalcResult {
  if (raw.mode === RankedMode.DRIFT_DUEL) {
    return calculateDriftDuelRankXp(raw, config);
  }
  return calculateEliminationRankXp(raw, config);
}
