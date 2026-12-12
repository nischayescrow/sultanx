import { MissionProgressStatus } from './mission.type';

export enum MissionButtonState {
  GO = 'GO',
  CLAIM = 'CLAIM',
  CLAIMED = 'CLAIMED',
}

/** Flattened board row for Unity Mission screen. */
export interface MissionBoardItem {
  missionId: number;
  /** SR1 … SR6; SR1 count and target are seconds (show mm:ss). */
  taskType: string;
  /**
   * BF53 · TC-908: `SINGLE_MATCH` (one match has to reach the target) or
   * `CUMULATIVE` (added up across matches); the PRG-12c HOW IT COUNTS line.
   */
  matchType: string | null;
  /** Progress units: SR1 in seconds, every other task as the catalog. */
  target: number;
  count: number;
  missionText: string;
  status: MissionProgressStatus;
  assetName: string;
  assetId: number;
  assetType: string;
  /** M14 (PRG-12): Mission Machine difficulty, `easy` / `medium` / `hard`. */
  difficulty: 'easy' | 'medium' | 'hard';
  /** M14: RC from `economy.mission_rc_table` (before the Prosperity Index). */
  rc: number;
  /** M14: BPXP for the mission; null until the pass boards carry it (A25 / M23). */
  bpxp: number | null;
}

export interface MissionBoardResponse {
  daily: MissionBoardItem[];
  weekly: MissionBoardItem[];
  /** M14: next daily / weekly reset on the server clock (Asia/Riyadh), ISO. */
  resets?: { daily: string; weekly: string };
  /** M14: server time the board was read (countdown base), ISO. */
  server_now?: string;
}

export interface MissionBoardReward {
  rewardId: string;
  quantity: number;
  assetName: string;
  assetId: number;
  assetType: string;
  currencyType?: string | number;
}

/**
 * One mission whose progress a settled match changed (G06 post-match
 * Missions step, PST-09): before / after count, completed when the target
 * was reached by this match, with the reward it paid.
 */
export interface MissionChange {
  mission_id: number;
  /** The mission's cadence (PST-09 tag pill: DAILY / WEEKLY). */
  cadence: 'daily' | 'weekly';
  /** SR1 … SR6. */
  task: string;
  text: string;
  /** before / after / target in progress units: SR1 in seconds (mm:ss). */
  before: number;
  after: number;
  target: number;
  completed: boolean;
  reward: { name: string; quantity: number; asset_type: string } | null;
  /** BPXP the completed mission put on the active Battle Pass (M23); null when none. */
  bpxp: number | null;
}

export interface MissionPopUpItem {
  missionId: number;
  missionText: string;
  target: number;
  quantity: number;
  assetName: string;
  assetId: number;
  assetType: string;
  /** BPXP credited by the auto-claim (M23); null when no pass took it. */
  bpxp?: number | null;
}

export interface MissionMatchEvalInput {
  userId: string;
  gameModeIdentity?: string | null;
  roomType?: number | null;
  /** Legacy settle row flag; true = a Custom Room (no mission credit, Room System R2). */
  isPrivateRoom?: boolean | null;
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
