import { PlayerRankNo } from '@/modules/user/schemas/user.schema';
import {
  DoNotFinishReason,
  RoomType,
} from '../match-player-data/schemas/match-players-data.schema';
import {
  DriftDuelRankXpInput,
  EliminationLobbyPeer,
  EliminationRankXpInput,
  RankedMode,
  RankExitKind,
  RankMatchOutcome,
  RankXpCalcInput,
} from '../rank-config/types/rank-xp.types';

export type RankSettlePeerEvidence = {
  userId: string;
  rank: PlayerRankNo;
  driftScore: number;
  position: number;
};

export type RankSettleSelfEvidence = {
  userId: string;
  playerRank: PlayerRankNo;
  position?: number;
  dnfReason?: number;
  driftScore?: number;
  highestSingleDriftScore?: number;
  topSpeedKmh?: number;
  duelWinStreakBeforeMatch: number;
};

/** Elimination Final-3 survival derived from finish position (Unity sends position only). */
export function reachedFinal3FromPosition(position?: number): boolean {
  return typeof position === 'number' && position >= 1 && position <= 3;
}

/**
 * True when gameMode identity is a ranked mode (Drift Duel or Elimination).
 * Training / Free Play identities return false and must not award RankXP.
 */
export function isRankedIdentity(identity: string | undefined): boolean {
  return (
    identity === RankedMode.DRIFT_DUEL || identity === RankedMode.ELIMINATION
  );
}

/**
 * Gate for match settle: ranked identity only in public online rooms.
 * Skips Training, custom rooms (CREATED/JOINED), and private rooms.
 * Used by RankMatchSettleService before building calc input / applying XP.
 */
export function isRankedSettle(
  identity: string | undefined,
  roomType?: RoomType,
  isPrivateRoom?: boolean,
): boolean {
  if (isPrivateRoom === true) return false;
  if (
    roomType === RoomType.TRAINING ||
    roomType === RoomType.CREATED_ROOM ||
    roomType === RoomType.JOINED_ROOM
  ) {
    return false;
  }
  return isRankedIdentity(identity);
}

/**
 * Maps DNF reason to RankExitKind for the calculator.
 * NONE (0) → finished; DISCONNECTED → disconnect penalty; QUIT → quit.
 */
export function toExitKind(dnfReason?: number): RankExitKind {
  if (dnfReason === DoNotFinishReason.DISCONNECTED) {
    return RankExitKind.DISCONNECT;
  }
  if (dnfReason === DoNotFinishReason.QUIT) {
    return RankExitKind.QUIT;
  }
  return RankExitKind.NONE;
}

/**
 * Drift Duel win/loss from finish position (1 = win, anything else = loss).
 * No DRAW path from settle evidence today — client would need an explicit draw flag.
 */
export function toDuelOutcome(position?: number): RankMatchOutcome {
  return position === 1 ? RankMatchOutcome.WIN : RankMatchOutcome.LOSS;
}

/**
 * Next duelWinStreak value to persist after this Drift Duel settle
 * (Rank_Algorithm Formulas #7 + R28, Drift Duel R13; decision 2026-10-22):
 * a clean win adds 1; a draw keeps the streak as it is (no reset, no
 * extension); a loss or quit/disconnect resets it to 0. A new play session
 * resets it too (play-session scope).
 */
export function duelStreakAfterMatch(
  outcome: RankMatchOutcome,
  exitKind: RankExitKind,
  streakBefore: number,
): number {
  if (exitKind !== RankExitKind.NONE) return 0;
  if (outcome === RankMatchOutcome.DRAW) return Math.max(0, streakBefore);
  if (outcome !== RankMatchOutcome.WIN) return 0;
  return Math.max(0, streakBefore) + 1;
}

/**
 * Builds RankXpCalcInput from settle evidence for the active game mode.
 * Routes Elimination vs Drift Duel and strips self out of the peer list first.
 */
export function buildRankXpCalcInput(
  identity: string,
  self: RankSettleSelfEvidence,
  peers: RankSettlePeerEvidence[],
): RankXpCalcInput {
  const exitKind = toExitKind(self.dnfReason);
  const others = peers.filter((p) => p.userId !== self.userId);

  if (identity === RankedMode.ELIMINATION) {
    return buildEliminationInput(self, others, exitKind);
  }

  return buildDriftDuelInput(self, others, exitKind);
}

/**
 * Maps 1v1 settle fields into DriftDuelRankXpInput for the calculator.
 * Uses the first other peer as the opponent; missing opponent defaults to Salik @ 0 DP.
 */
function buildDriftDuelInput(
  self: RankSettleSelfEvidence,
  others: RankSettlePeerEvidence[],
  exitKind: RankExitKind,
): DriftDuelRankXpInput {
  const opponent = others[0];
  return {
    mode: RankedMode.DRIFT_DUEL,
    outcome: toDuelOutcome(self.position),
    playerRank: self.playerRank,
    opponentRank: opponent?.rank ?? PlayerRankNo.SALIK,
    playerDriftScore: self.driftScore ?? 0,
    opponentDriftScore: opponent?.driftScore ?? 0,
    highestSingleDriftScore: self.highestSingleDriftScore ?? 0,
    topSpeedKmh: self.topSpeedKmh ?? 0,
    duelWinStreakBeforeMatch: self.duelWinStreakBeforeMatch,
    exitKind,
  };
}

/**
 * Maps lobby settle fields into EliminationRankXpInput for the calculator.
 * Marks peers with worse (higher) place as outlasted.
 * reachedFinal3 / quitAfterFinal3 are derived from position (≤ 3).
 */
function buildEliminationInput(
  self: RankSettleSelfEvidence,
  others: RankSettlePeerEvidence[],
  exitKind: RankExitKind,
): EliminationRankXpInput {
  const position = self.position ?? others.length + 1;
  const lobbySize = Math.max(1, others.length + 1);
  const reachedFinal3 = reachedFinal3FromPosition(position);
  const peers: EliminationLobbyPeer[] = others.map((p) => ({
    userId: p.userId,
    rank: p.rank,
    driftScore: p.driftScore,
    position: p.position,
    outlastedByPlayer: p.position > position,
  }));

  return {
    mode: RankedMode.ELIMINATION,
    position,
    lobbySize,
    playerDriftScore: self.driftScore ?? 0,
    highestSingleDriftScore: self.highestSingleDriftScore ?? 0,
    topSpeedKmh: self.topSpeedKmh ?? 0,
    reachedFinal3,
    playerRank: self.playerRank,
    peers,
    quitAfterFinal3: exitKind === RankExitKind.QUIT ? reachedFinal3 : undefined,
    exitKind,
  };
}
