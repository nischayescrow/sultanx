import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import { RankConfigConstants } from './rank-config.types';

export enum RankedMode {
  DRIFT_DUEL = 'DriftDual',
  ELIMINATION = 'Eliminate',
}

export enum RankMatchOutcome {
  WIN = 'WIN',
  LOSS = 'LOSS',
  DRAW = 'DRAW',
}

export enum RankExitKind {
  NONE = 'NONE',
  QUIT = 'QUIT',
  DISCONNECT = 'DISCONNECT',
}

/** Drift Duel RankXP input (server-built evidence). */
export type DriftDuelRankXpInput = {
  mode: RankedMode.DRIFT_DUEL;
  outcome: RankMatchOutcome;
  playerRank: PlayerRankNo;
  opponentRank: PlayerRankNo;
  playerDriftScore: number;
  opponentDriftScore: number;
  highestSingleDriftScore: number;
  topSpeedKmh: number;
  /** Consecutive ranked Drift Duel wins *before* this match settles (streak bonus uses post-win count). */
  duelWinStreakBeforeMatch: number;
  exitKind?: RankExitKind;
};

/** One lobby peer for Elimination outlast / DP standing. */
export type EliminationLobbyPeer = {
  userId?: string;
  rank: PlayerRankNo;
  driftScore: number;
  /** Final placement 1 = best. */
  position: number;
  /** True if this peer was eliminated before the player (player outlasted them). */
  outlastedByPlayer?: boolean;
};

export type EliminationRankXpInput = {
  mode: RankedMode.ELIMINATION;
  position: number;
  lobbySize: number;
  playerDriftScore: number;
  highestSingleDriftScore: number;
  topSpeedKmh: number;
  reachedFinal3: boolean;
  playerRank: PlayerRankNo;
  peers: EliminationLobbyPeer[];
  /** Quit before Final-3 vs after Final-3 (ignored if exitKind is DISCONNECT). */
  quitAfterFinal3?: boolean;
  exitKind?: RankExitKind;
};

export type RankXpCalcInput = DriftDuelRankXpInput | EliminationRankXpInput;

export type DriftDuelRankXpBreakdown = {
  mode: RankedMode.DRIFT_DUEL;
  overridden: boolean;
  exitKind: RankExitKind;
  base_result_xp: number;
  rank_diff_multiplier: number;
  base_after_multiplier: number;
  dp_bonus_xp: number;
  elite_single_drift_xp: number;
  speed_bonus_xp: number;
  win_streak_xp: number;
  total_rank_xp: number;
};

export type EliminationRankXpBreakdown = {
  mode: RankedMode.ELIMINATION;
  overridden: boolean;
  exitKind: RankExitKind;
  placement_xp: number;
  dp_position_xp: number;
  elite_single_drift_xp: number;
  speed_bonus_xp: number;
  final3_survival_xp: number;
  outlast_higher_xp: number;
  outlast_same_xp: number;
  total_rank_xp: number;
};

export type RankXpCalcResult =
  | DriftDuelRankXpBreakdown
  | EliminationRankXpBreakdown;

export type RankXpPreviewPayload = {
  input: RankXpCalcInput;
  config?: RankConfigConstants;
};
