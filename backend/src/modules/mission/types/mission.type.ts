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

export interface MissionDoc {
  id: string;
  missionId: number;
  seasonId: number;
  type: MissionType;
  week: number | null;
  day: number | null;
  taskType: MissionTaskType;
  mode: MissionMode;
  matchType: MissionMatchType;
  target: number;
  missionText: string;
  rewardId: string;
  rewardName?: string;
  difficulty: MissionDifficulty;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface MissionFullDoc {
  id: string;
  missionId: number;
  seasonId: number;
  type: MissionType;
  week: number | null;
  day: number | null;
  taskType: MissionTaskType;
  mode: MissionMode;
  matchType: MissionMatchType;
  target: number;
  missionText: { en: string; ar: string };
  rewardId: string;
  rewardName?: string;
  difficulty: MissionDifficulty;
  isActive: boolean;
  createdAt?: Date;
  updatedAt?: Date;
}

export interface MissionFindAllResType {
  data: MissionDoc[];
  total: number;
  page: number;
  limit: number;
}
