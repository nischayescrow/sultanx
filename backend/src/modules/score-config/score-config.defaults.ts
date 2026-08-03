import { ScoreConfigStatus } from './schemas/score-config.schema';
import { ScoreConfigConstants } from './types/score-config.types';

/** Known gameModes collection _ids (prod/staging seeds). */
export const SCORE_GAME_MODE_IDS = {
  DriftDual: '69b8df035d30e6137b6a32de',
  FreeToPlay: '69aecc56411bd36e86411b8c',
  Eliminate: '69c791ee929edb39430c7d88',
  Training: '69ca6c4f6c2242376066f35a',
} as const;

const sharedCaps = {
  maxDriftScore: 500000,
  maxPeakSpeed: 400,
  maxLongestDriftSec: 600,
  maxPlayTimeSec: 900,
};

const sharedTiers = [
  { minWins: 2, exp: 5 },
  { minWins: 3, exp: 10 },
  { minWins: 4, exp: 15 },
  { minWins: 5, exp: 20 },
];

const baseConstants = {
  version: 1,
  status: ScoreConfigStatus.ACTIVE,
  driftPointExpPerUnit: 1,
  longestDriftBaseSeconds: 1,
  longestDriftExpPerSecond: 0.5,
  speedBaseSpeed: 60,
  speedBaseXp: 2,
  speedExponent: 3,
  speedCapSpeed: 200,
  speedCapXp: 74,
  matchWinExp: 30,
  matchLossExp: 10,
  matchDrawExp: 15,
  winStreakTiers: sharedTiers,
  firstMatchOfDayExp: 15,
  playTimeBaseSeconds: 1,
  playTimeExpPerSecond: 0.06,
  softCurrencyRatio: 0.1,
  enableMatchResult: true,
  enableWinStreak: true,
  enableFirstMatchOfDay: true,
  enableChallengeExp: false,
  inputCaps: sharedCaps,
};

export const SCORE_CONFIG_DEFAULTS: ScoreConfigConstants[] = [
  {
    ...baseConstants,
    gameMode: SCORE_GAME_MODE_IDS.DriftDual,
    driftPointsPerExp: 500,
    enablePlayTime: false,
  },
  {
    ...baseConstants,
    gameMode: SCORE_GAME_MODE_IDS.Eliminate,
    driftPointsPerExp: 500,
    enablePlayTime: true,
  },
  {
    ...baseConstants,
    gameMode: SCORE_GAME_MODE_IDS.FreeToPlay,
    driftPointsPerExp: 2500,
    enablePlayTime: false,
  },
  {
    ...baseConstants,
    gameMode: SCORE_GAME_MODE_IDS.Training,
    driftPointsPerExp: 2500,
    enablePlayTime: false,
  },
];
