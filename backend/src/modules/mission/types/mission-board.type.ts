import {
  MissionProgressStatus,
  MissionType,
} from './mission.type';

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
  type: MissionType;
  missionText: string;
  target: number;
  count: number;
  quantity: number;
  assetName: string;
  assetId: number;
  assetType: string;
  gameDataTrnxId?: string | null;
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
