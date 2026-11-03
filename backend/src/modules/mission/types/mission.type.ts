export enum MissionType {
  DAILY = 'DAILY',
  WEEKLY = 'WEEKLY',
}

export enum MissionTaskType {
  SR1 = 'SR1', // Play Time (target in minutes, progress in seconds)
  SR2 = 'SR2', // Drift Point
  SR3 = 'SR3', // Highest DP in One Drift
  SR4 = 'SR4', // Top Speed when Drifting
  SR5 = 'SR5', // Match Result (wins)
  SR6 = 'SR6', // Win Streak
}

export enum MissionMode {
  DRIFT_DUEL = 'DRIFT_DUEL',
  ELIMINATION = 'ELIMINATION',
  DRIFT_CLUB = 'DRIFT_CLUB',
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
  [MissionMode.DRIFT_CLUB]: 'FreeToPlay',
};

/** Modes evaluated by the mission engine. Drift Club uses GameMode identity FreeToPlay. */
export const MISSION_EVAL_MODES: ReadonlySet<MissionMode> = new Set([
  MissionMode.DRIFT_DUEL,
  MissionMode.ELIMINATION,
  MissionMode.DRIFT_CLUB,
  MissionMode.TRAINING,
]);

/** Catalog rows saved before the rename still count as Drift Club. */
const LEGACY_DRIFT_CLUB_MODE = 'FREE_PLAY';

export function catalogModeMatches(
  storedMode: string | null | undefined,
  resolved: MissionMode,
): boolean {
  if (storedMode === resolved) {
    return true;
  }
  return (
    resolved === MissionMode.DRIFT_CLUB && storedMode === LEGACY_DRIFT_CLUB_MODE
  );
}

export const MISSION_FTUE_MATCH_UNLOCK = 10;

/**
 * SR1 Play Time (Mission Machine #1): the catalog / admin target is in
 * minutes, progress (`count`) is in seconds summed across matches; the client
 * shows mm:ss (12:45 / 20:00).
 */
export const SR1_SECONDS_PER_TARGET = 60;

/**
 * The one point where a catalog row's target turns into progress units: an
 * SR1 row gets its target in seconds, every other row is returned as is.
 * Applied to the catalog the board and the evaluator compare against.
 */
export function toProgressUnits<
  T extends { taskType: MissionTaskType | string; target: number },
>(mission: T): T {
  return mission.taskType === MissionTaskType.SR1
    ? { ...mission, target: mission.target * SR1_SECONDS_PER_TARGET }
    : mission;
}

/**
 * Resolve catalog mode from settle identity + roomType (Training = roomType 3).
 * Custom Rooms resolve to null: zero progression of any kind, missions
 * included (Room System R2, Drift Club #14).
 */
export function resolveMissionModeFromMatch(
  gameModeIdentity: string | null | undefined,
  roomType: number | null | undefined,
  isPrivateRoom?: boolean | null,
): MissionMode | null {
  // RoomType.TRAINING = 3
  if (roomType === 3) {
    return MissionMode.TRAINING;
  }
  // RoomType.CREATED_ROOM = 1 / JOINED_ROOM = 2 (public or private Custom
  // Room); a private room flag on any other row counts as one too.
  if (roomType === 1 || roomType === 2 || isPrivateRoom === true) {
    return null;
  }
  if (gameModeIdentity === 'DriftDual') {
    return MissionMode.DRIFT_DUEL;
  }
  if (gameModeIdentity === 'Eliminate') {
    return MissionMode.ELIMINATION;
  }
  if (gameModeIdentity === 'FreeToPlay') {
    return MissionMode.DRIFT_CLUB;
  }
  return null;
}
