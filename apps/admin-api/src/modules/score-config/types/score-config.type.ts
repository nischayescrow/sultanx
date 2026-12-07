import {
  ScoreBoardLabelCopy,
  ScoreConfigStatus,
  ScoreInputCaps,
  WinStreakTier,
} from '../schemas/score-config.schema';

export type ScoreConfigConstants = {
  gameMode: string;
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
  duration?: number;
  intervalTime?: number;
  popUpCountDown?: number;
  inputCaps: ScoreInputCaps;
  labels: ScoreBoardLabelCopy;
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
  duration?: number;
  intervalTime?: number;
  popUpCountDown?: number;
  inputCaps: ScoreInputCaps;
  labels: ScoreBoardLabelCopy;
  createdAt?: Date;
  updatedAt?: Date;
};

export type ScoreConfigFindAllResType = {
  data: ScoreConfigDoc[];
  total: number;
  page: number;
  limit: number;
};
