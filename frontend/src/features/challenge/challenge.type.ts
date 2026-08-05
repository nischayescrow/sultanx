export const ChallengeStatus = {
  ACTIVE: "active",
  INACTIVE: "inactive",
} as const;

export type ChallengeStatusValue =
  (typeof ChallengeStatus)[keyof typeof ChallengeStatus];



export const ChallengeMetric = {
  HIGHEST_DRIFT_SCORE: "highestDriftScore",
  LONGEST_DRIFT_TIME_SEC: "longestDriftTimeSec",
} as const;

export type ChallengeMetricValue =
  (typeof ChallengeMetric)[keyof typeof ChallengeMetric];

export interface ChallengeDoc {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  gameMode: string;
  gameModeName?: string;
  status: ChallengeStatusValue;
  metric: ChallengeMetricValue;
  iconId: number;
  winExp: number;
  lossExp: number;
  drawExp: number;
  maxXpPerMatch: number;
  metaData: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface ChallengeFullDoc {
  id: string;
  code: string;
  name: { en: string; ar: string };
  description?: { en: string; ar: string } | null;
  gameMode: string;
  gameModeName?: string;
  status: ChallengeStatusValue;
  metric: ChallengeMetricValue;
  iconId: number;
  winExp: number;
  lossExp: number;
  drawExp: number;
  maxXpPerMatch: number;
  metaData: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}
