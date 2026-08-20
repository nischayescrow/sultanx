import { ChallengeResultDto } from '@/modules/match-player-data/dto/generate-scoreboard.dto';
import {
  ScoreConfigStatus,
  WinStreakTier,
  ScoreInputCaps,
} from '../schemas/score-config.schema';
import { ChallengeResDoc } from '@/modules/challenge/types/challenge.type';
import { Challenge } from '@/modules/challenge/schemas/challenge.schema';
import { MongoEntity } from '@/types/common.type';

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
  inputCaps: ScoreInputCaps;
  challenges: MongoEntity<Challenge>[];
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
  outcome?: MatchOutcome;
  winStreak: number;
  isFirstMatchOfDay: boolean;
  isEarlyExit?: boolean;
  challengesResults?: ChallengeResultDto[];
};

/** Pre-match XP bar fields attached to scoreboard responses. */
export type ScoreboardLevelSnapshot = {
  level: number;
  current_xp: number;
  level_target: number;
  currentBase_XP: number;
  xpFillImage_Percentage: number;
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
  match_result?: MatchOutcome;
  match_result_xp: number;
  win_streak: number;
  win_streak_xp: number;
  first_match_of_day: boolean;
  first_match_of_day_xp: number;
  total_xp: number;
  coins: number;
  level: number;
  current_xp: number;
  level_target: number;
  currentBase_XP: number;
  xpFillImage_Percentage: number;
};
