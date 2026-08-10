export type ScoreConfigStatus = "active" | "inactive";

export type WinStreakTier = {
  minWins: number;
  exp: number;
};

export type ScoreInputCaps = {
  maxDriftScore: number;
  maxPeakSpeed: number;
  maxLongestDriftSec: number;
  maxPlayTimeSec: number;
};

export type ScoreConfigDoc = {
  id: string;
  gameMode: string;
  gameModeName?: string;
  version: number;
  status: ScoreConfigStatus;
  driftPointsPerExp: number;
  driftPointExpPerUnit: number;
  longestDriftBaseSeconds: number;
  longestDriftExpPerSecond: number;
  speedBaseSpeed: number;
  speedBaseXp: number;
  speedExponent: number;
  speedCapSpeed: number;
  speedCapXp: number;
  matchWinExp: number;
  matchLossExp: number;
  matchDrawExp: number;
  winStreakTiers: WinStreakTier[];
  firstMatchOfDayExp: number;
  playTimeBaseSeconds: number;
  playTimeExpPerSecond: number;
  softCurrencyRatio: number;
  challenges: string[];
  enablePlayTime: boolean;
  enableMatchResult: boolean;
  enableWinStreak: boolean;
  enableFirstMatchOfDay: boolean;
  enableChallengeExp: boolean;
  inputCaps: ScoreInputCaps;
  createdAt: string;
  updatedAt?: string;
};

export type ScoreConfigFullDoc = ScoreConfigDoc;
