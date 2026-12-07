export const MissionType = {
  DAILY: "DAILY",
  WEEKLY: "WEEKLY",
} as const;

export type MissionTypeValue =
  (typeof MissionType)[keyof typeof MissionType];

export const MissionTaskType = {
  SR1: "SR1",
  SR2: "SR2",
  SR3: "SR3",
  SR4: "SR4",
  SR5: "SR5",
  SR6: "SR6",
} as const;

export type MissionTaskTypeValue =
  (typeof MissionTaskType)[keyof typeof MissionTaskType];

/** Display names matching backend MissionTaskType comments. */
export const MissionTaskTypeLabels: Record<MissionTaskTypeValue, string> = {
  SR1: "Play Time (minutes)",
  SR2: "Drift Point",
  SR3: "Highest DP in One Drift",
  SR4: "Top Speed when Drifting",
  SR5: "Match Result (wins)",
  SR6: "Win Streak",
};

export const MissionMode = {
  DRIFT_DUEL: "DRIFT_DUEL",
  ELIMINATION: "ELIMINATION",
  DRIFT_CLUB: "DRIFT_CLUB",
  TRAINING: "TRAINING",
} as const;

export type MissionModeValue =
  (typeof MissionMode)[keyof typeof MissionMode];

export const MissionMatchType = {
  SINGLE_MATCH: "SINGLE_MATCH",
  CUMULATIVE: "CUMULATIVE",
} as const;

export type MissionMatchTypeValue =
  (typeof MissionMatchType)[keyof typeof MissionMatchType];

export const MissionDifficulty = {
  EASY: "EASY",
  MEDIUM: "MEDIUM",
  HARD: "HARD",
} as const;

export type MissionDifficultyValue =
  (typeof MissionDifficulty)[keyof typeof MissionDifficulty];

export interface MissionDoc {
  id: string;
  missionId: number;
  seasonId: number;
  type: MissionTypeValue;
  week: number | null;
  day: number | null;
  taskType: MissionTaskTypeValue;
  mode: MissionModeValue;
  matchType: MissionMatchTypeValue;
  target: number;
  missionText: string;
  rewardId: string;
  rewardName?: string;
  difficulty: MissionDifficultyValue;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface MissionFullDoc {
  id: string;
  missionId: number;
  seasonId: number;
  type: MissionTypeValue;
  week: number | null;
  day: number | null;
  taskType: MissionTaskTypeValue;
  mode: MissionModeValue;
  matchType: MissionMatchTypeValue;
  target: number;
  missionText: { en: string; ar: string };
  rewardId: string;
  rewardName?: string;
  difficulty: MissionDifficultyValue;
  isActive: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SeasonOption {
  id: string;
  seasonId: number;
  name: string;
  isActive: boolean;
  totalWeeks: number;
}
