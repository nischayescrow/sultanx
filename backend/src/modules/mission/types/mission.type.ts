export enum MissionType {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
}

export enum MissionTaskType {
  SR1 = 'SR1', // Play Time (minutes)
  SR2 = 'SR2', // Drift Point
  SR3 = 'SR3', // Highest DP in One Drift
  SR4 = 'SR4', // Top Speed when Drifting
  SR5 = 'SR5', // Match Result (wins)
  SR6 = 'SR6', // Win Streak
}

export enum MissionMode {
  DRIFT_DUEL = 'DRIFT_DUEL',
  ELIMINATION = 'ELIMINATION',
  FREE_PLAY = 'FREE_PLAY',
  TRAINING = 'TRAINING',
}

export enum MissionMatchType {
  SINGLE_MATCH = 'SINGLE_MATCH',
  CUMULATIVE = 'CUMULATIVE',
}

export enum MissionDifficulty {
  EASY = 'EASY',
  MEDIUM = 'MEDIUM',
  HARD = 'HARD',
}

export enum MissionProgressStatus {
  LOCKED = 'LOCKED',
  ACTIVE = 'ACTIVE',
  COMPLETED = 'COMPLETED',
  CLAIMED = 'CLAIMED',
  EXPIRED = 'EXPIRED',
}

/** Maps catalog mode → GameMode.identity (Training uses roomType instead). */
export const MISSION_MODE_IDENTITY: Record<
  Exclude<MissionMode, MissionMode.TRAINING>,
  string
> = {
  [MissionMode.DRIFT_DUEL]: 'DriftDual',
  [MissionMode.ELIMINATION]: 'Eliminate',
  [MissionMode.FREE_PLAY]: 'FreeToPlay',
};

/** Modes evaluated by the mission engine (Drift Club / FreeToPlay excluded). */
export const MISSION_EVAL_MODES: ReadonlySet<MissionMode> = new Set([
  MissionMode.DRIFT_DUEL,
  MissionMode.ELIMINATION,
  MissionMode.TRAINING,
]);

export const MISSION_FTUE_MATCH_UNLOCK = 10;

/** Resolve catalog mode from settle identity + roomType (Training = roomType 3). */
export function resolveMissionModeFromMatch(
  gameModeIdentity: string | null | undefined,
  roomType: number | null | undefined,
): MissionMode | null {
  // RoomType.TRAINING = 3
  if (roomType === 3) {
    return MissionMode.TRAINING;
  }
  if (gameModeIdentity === 'DriftDual') {
    return MissionMode.DRIFT_DUEL;
  }
  if (gameModeIdentity === 'Eliminate') {
    return MissionMode.ELIMINATION;
  }
  return null;
}
