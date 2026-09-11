export type ScoreConfigStatus = "active" | "inactive";

export type ScoreConfigDeleteCheck = {
  canDelete: boolean;
  gameModeName: string;
  version: number;
};

export type WinStreakTier = {
  minWins: number;
  exp: number;
};

export type MaxDriftScoreByRoom = {
  online: number;
  customPublic: number;
  customPrivate: number;
  training: number;
};

export type ScoreInputCaps = {
  maxDriftScore: number;
  maxDriftScoreByRoom: MaxDriftScoreByRoom;
  maxPeakSpeed: number;
  maxLongestDriftSec: number;
  maxPlayTimeSec: number;
};

export type LocalizedLabel = {
  en: string;
  ar: string;
};

export type ScoreBoardLabels = {
  drift_score: LocalizedLabel;
  longest_drift_sec: LocalizedLabel;
  peak_speed: LocalizedLabel;
  play_time_sec: LocalizedLabel;
  match_result: LocalizedLabel;
  win_streak: LocalizedLabel;
  first_match_of_day: LocalizedLabel;
  challenge_rewards: LocalizedLabel;
  total_xp: LocalizedLabel;
  coins: LocalizedLabel;
  level_progress: LocalizedLabel;
  level: LocalizedLabel;
  reward_title: LocalizedLabel;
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
  labels: ScoreBoardLabels;
  createdAt: string;
  updatedAt?: string;
};

export type ScoreConfigFullDoc = ScoreConfigDoc;

export const DEFAULT_SCOREBOARD_LABEL_EN = {
  drift_score: "Drift Point",
  longest_drift_sec: "Longest Drift",
  peak_speed: "Peak Drift Speed",
  play_time_sec: "Play Time",
  match_result: "Match Result",
  win_streak: "Win Streak",
  first_match_of_day: "First Match Of The Day",
  challenge_rewards: "Challenge Rewards",
  total_xp: "TOTAL XP",
  coins: "YOU EARNED",
  level_progress: "LEVEL PROGRESS",
  level: "Level",
  reward_title: "REWARDS",
} as const;

export const SCOREBOARD_LABEL_FIELDS = [
  { key: "drift_score", label: "Drift Score Label" },
  { key: "longest_drift_sec", label: "Longest Drift Label" },
  { key: "peak_speed", label: "Peak Speed Label" },
  { key: "play_time_sec", label: "Play Time Label" },
  { key: "match_result", label: "Match Result Label" },
  { key: "win_streak", label: "Win Streak Label" },
  { key: "first_match_of_day", label: "First Match Of Day Label" },
  { key: "challenge_rewards", label: "Challenge Rewards Label" },
  { key: "total_xp", label: "Total XP Label" },
  { key: "coins", label: "Coins Label" },
  { key: "level_progress", label: "Level Progress Label" },
  { key: "level", label: "Level Label" },
  { key: "reward_title", label: "Reward Title Label" },
] as const;
