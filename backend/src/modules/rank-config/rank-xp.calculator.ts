import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  DriftDuelRankXpConfig,
  EliminationRankXpConfig,
  RankEliteDriftTier,
  RankInputCaps,
  RankSpeedBonusTier,
  RankWinStreakTier,
} from './schemas/rank-config.schema';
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundXp(value: number): number {
  return Math.round(value);
}

function pickEliteXp(
  score: number,
  tiers: RankEliteDriftTier[],
): number {
  const sorted = [...tiers].sort((a, b) => b.minScore - a.minScore);
  for (const tier of sorted) {
    if (score >= tier.minScore) return tier.xp;
  }
  return 0;
}

function pickSpeedXp(speedKmh: number, tiers: RankSpeedBonusTier[]): number {
  const sorted = [...tiers].sort((a, b) => b.minKmh - a.minKmh);
  for (const tier of sorted) {
    if (speedKmh >= tier.minKmh) return tier.xp;
  }
  return 0;
}

function pickWinStreakXp(streak: number, tiers: RankWinStreakTier[]): number {
  if (streak < 1 || !tiers?.length) return 0;
  let best = 0;
  for (const tier of tiers) {
    if (streak >= tier.minWins && tier.xp > best) best = tier.xp;
  }
  return best;
}

/**
 * Positive = opponent has higher prestige (lower PlayerRankNo enum).
 * Enum steps: SALIK=6 … SULTAN_X=1; adjacent ranks differ by 1.
 */
export function fullRankDelta(
  playerRank: PlayerRankNo,
  opponentRank: PlayerRankNo,
): number {
  return playerRank - opponentRank;
}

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
    return cfg.sameRankMult; // lost to higher — standard
  }

  return cfg.sameRankMult; // DRAW
}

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

  let base_result_xp = 0;
  switch (raw.outcome) {
    case RankMatchOutcome.WIN:
      base_result_xp = cfg.winBaseXp;
      break;
    case RankMatchOutcome.LOSS:
      base_result_xp = cfg.lossBaseXp;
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

  const dp_bonus_xp = calcDriftPointsPerformanceXp(
    driftScore,
    opponentDp,
    cfg,
  );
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
 * DP standing among lobby (1 = highest DP).
 */
export function calcEliminationDpPositionXp(
  playerDp: number,
  peers: EliminationLobbyPeer[],
  cfg: EliminationRankXpConfig,
): number {
  const scores = peers.map((p) => p.driftScore);
  const all = [...scores, playerDp].sort((a, b) => b - a);
  const n = all.length;
  if (n <= 0) return cfg.dpBottom50Xp;

  let rankIndex = all.findIndex((s) => s === playerDp);
  if (rankIndex < 0) rankIndex = n - 1;

  if (rankIndex < n * 0.25) return cfg.dpTop25Xp;
  if (rankIndex < n * 0.5) return cfg.dpTop50Xp;
  if (rankIndex >= n * 0.75) return cfg.dpBottom25Xp;
  return cfg.dpBottom50Xp;
}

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
    if (delta > 0) higherCount += 1; // peer higher prestige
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
  const dp_position_xp = calcEliminationDpPositionXp(
    driftScore,
    raw.peers ?? [],
    cfg,
  );
  const elite_single_drift_xp = pickEliteXp(
    highestSingle,
    cfg.eliteSingleDriftTiers,
  );
  const speed_bonus_xp = pickSpeedXp(speedKmh, cfg.speedBonusTiers);
  const final3_survival_xp = raw.reachedFinal3 ? cfg.final3SurvivalXp : 0;
  const outlast = calcOutlastBonuses(
    raw.playerRank,
    raw.peers ?? [],
    cfg,
  );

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

/** Pure RankXP entry — no DB. */
export function calculateRankXp(
  raw: RankXpCalcInput,
  config: RankConfigConstants,
): RankXpCalcResult {
  if (raw.mode === RankedMode.DRIFT_DUEL) {
    return calculateDriftDuelRankXp(raw, config);
  }
  return calculateEliminationRankXp(raw, config);
}
