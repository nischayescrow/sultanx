import { ChallengeResultDto } from '@/modules/match-player-data/dto/generate-scoreboard.dto';
import {
  ScoreBoardLabelCopy,
  ScoreConfigStatus,
  WinStreakTier,
  ScoreInputCaps,
} from '../schemas/score-config.schema';
import { Challenge } from '@/modules/challenge/schemas/challenge.schema';
import { MongoEntity } from '@/types/common.type';
import type { RewardRulesV2 } from './reward-rules.types';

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
  enablePlayTime: boolean;
  enableMatchResult: boolean;
  enableWinStreak: boolean;
  enableFirstMatchOfDay: boolean;
  enableChallengeExp: boolean;
  /** FreeToPlay-only global challenge timings (optional on other modes). */
  duration?: number;
  intervalTime?: number;
  popUpCountDown?: number;
  inputCaps: ScoreInputCaps;
  labels: ScoreBoardLabelCopy;
  challenges: MongoEntity<Challenge>[];
  /** Reward rules v2 from the row, or null when the row predates v2. */
  rules?: RewardRulesV2 | null;
};

/** Resolved (single-lang) scoreboard UI titles for the client. */
export type ScoreBoardLabels = {
  drift_score: string;
  longest_drift_sec: string;
  peak_speed: string;
  play_time_sec: string;
  match_result: string;
  win_streak: string;
  first_match_of_day: string;
  challenge_rewards: string;
  total_xp: string;
  coins: string;
  level_progress: string;
  level: string;
  reward_title: string;
};

export enum MatchOutcome {
  WIN = 'WIN',
  LOSS = 'LOSS',
  DRAW = 'DRAW',
}

export type ScoreCalcInput = {
  driftScore: number;
  longestDriftSec: number;
  peakSpeed: number;
  playTimeSec: number;
  outcome: MatchOutcome;
  winStreak: number;
  isFirstMatchOfDay: boolean;
  isEarlyExit?: boolean;
  challengesResults?: ChallengeResultDto[];
  /** Used to pick inputCaps.maxDriftScoreByRoom; omit → legacy maxDriftScore. */
  roomType?: number;
  isPrivateRoom?: boolean;
};

/** Pre-match XP bar fields attached to scoreboard responses. */
export type ScoreboardLevelSnapshot = {
  level: number;
  current_xp: number;
  level_target: number;
  currentBase_XP: number;
  xpFillImage_Percentage: number;
  /** Level 50 reached (M08): full bar, 'Max level'. */
  is_max_level?: boolean;
};

export type ScoreBoardFlat = {
  drift_score: number;
  drift_score_xp: number;
  longest_drift_sec: number;
  longest_drift_xp: number;
  peak_speed: number;
  peak_speed_xp: number;
  play_time_sec: number;
  play_time_xp: number;
  match_result?: MatchOutcome | string;
  match_result_xp: number;
  win_streak: number;
  win_streak_xp: number;
  first_match_of_day: boolean;
  first_match_of_day_xp: number;
  total_challenges?: number;
  challenges_xp?: number;
  total_xp: number;
  coins: number;
  level: number;
  current_xp: number;
  level_target: number;
  xpFillImage_Percentage: number;
  labels: ScoreBoardLabels;
};
