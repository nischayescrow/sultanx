import { MissionProgressStatus } from './mission.type';

export enum MissionButtonState {
  GO = 'GO',
  CLAIM = 'CLAIM',
  CLAIMED = 'CLAIMED',
}

/** Flattened board row for Unity Mission screen. */
export interface MissionBoardItem {
  missionId: number;
  target: number;
  count: number;
  missionText: string;
  status: MissionProgressStatus;
  assetName: string;
  assetId: number;
  assetType: string;
}

export interface MissionBoardResponse {
  daily: MissionBoardItem[];
  weekly: MissionBoardItem[];
}

export interface MissionBoardReward {
  rewardId: string;
  quantity: number;
  assetName: string;
  assetId: number;
  assetType: string;
  currencyType?: string | number;
}

export interface MissionPopUpItem {
  missionId: number;
  missionText: string;
  target: number;
  quantity: number;
  assetName: string;
  assetId: number;
  assetType: string;
}

export interface MissionMatchEvalInput {
  userId: string;
  gameModeIdentity?: string | null;
  roomType?: number | null;
  position: number;
  dnfReason: number;
  finishTimeSec: number;
  driftScore: number;
  topSpeed: number;
  highestSingleDriftScore: number;
  userLang?: string;
  /**
   * Server settlement (G01) inputs. When `serverSettle` is set the Mission
   * Machine rules apply in full: Elimination SR5 = a top-2 finish (R5), SR6
   * counts Drift Duel only (R6), a draw is not a win and keeps the SR6
   * streak, and SR1 counts `playSeconds` (match_start → match_end or
   * eliminated_at, R1) instead of `finishTimeSec`.
   */
  serverSettle?: boolean;
  isDraw?: boolean;
  isTop2?: boolean;
  playSeconds?: number;
}

export function buttonStateFromStatus(
  status: MissionProgressStatus,
): MissionButtonState {
  if (status === MissionProgressStatus.CLAIMED) {
    return MissionButtonState.CLAIMED;
  }
  if (status === MissionProgressStatus.COMPLETED) {
    return MissionButtonState.CLAIM;
  }
  return MissionButtonState.GO;
}
