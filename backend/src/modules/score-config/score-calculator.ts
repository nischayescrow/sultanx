import {
  MatchOutcome,
  ScoreCalcInput,
  ScoreConfigConstants,
} from './types/score-config.types';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundXp(value: number): number {
  return Math.round(value);
}

export function calcDriftPointExp(
  driftPoints: number,
  config: ScoreConfigConstants,
): number {
  if (config.driftPointsPerExp <= 0) return 0;
  return (driftPoints / config.driftPointsPerExp) * config.driftPointExpPerUnit;
}

export function calcLongestDriftExp(
  seconds: number,
  config: ScoreConfigConstants,
): number {
  if (config.longestDriftBaseSeconds <= 0) return 0;
  return (
    (seconds / config.longestDriftBaseSeconds) * config.longestDriftExpPerSecond
  );
}

export function calcPeakSpeedExp(
  userSpeed: number,
  config: ScoreConfigConstants,
): number {
  if (userSpeed <= 0 || config.speedBaseSpeed <= 0) return 0;
  const clamped = Math.min(userSpeed, config.speedCapSpeed);
  const ratio = clamped / config.speedBaseSpeed;
  const exp = config.speedBaseXp * Math.pow(ratio, config.speedExponent);
  return Math.min(exp, config.speedCapXp);
}

export function calcMatchResultExp(
  outcome: MatchOutcome,
  config: ScoreConfigConstants,
): number {
  switch (outcome) {
    case MatchOutcome.WIN:
      return config.matchWinExp;
    case MatchOutcome.LOSS:
      return config.matchLossExp;
    case MatchOutcome.DRAW:
      return config.matchDrawExp;
    default:
      return 0;
  }
}

export function calcWinStreakExp(
  streak: number,
  config: ScoreConfigConstants,
): number {
  if (!config.winStreakTiers?.length || streak < 1) return 0;
  let best = 0;
  for (const tier of config.winStreakTiers) {
    if (streak >= tier.minWins && tier.exp > best) best = tier.exp;
  }
  return best;
}

export function calcPlayTimeExp(
  seconds: number,
  config: ScoreConfigConstants,
): number {
  if (config.playTimeBaseSeconds <= 0) return 0;
  return (seconds / config.playTimeBaseSeconds) * config.playTimeExpPerSecond;
}

export type ScoreCalcResult = {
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
};

/**
 * Unity/PDF score formulas. Challenge XP is intentionally skipped.
 */
export function calculateMatchScore(
  raw: ScoreCalcInput,
  config: ScoreConfigConstants,
): ScoreCalcResult {
  const caps = config.inputCaps;

  const driftScore = clamp(raw.driftScore, 0, caps.maxDriftScore);
  const longestDriftSec = clamp(
    raw.longestDriftSec,
    0,
    caps.maxLongestDriftSec,
  );
  const peakSpeed = clamp(raw.peakSpeed, 0, caps.maxPeakSpeed);
  const playTimeSec = clamp(raw.playTimeSec, 0, caps.maxPlayTimeSec);
  const winStreak = Math.max(0, Math.floor(raw.winStreak));
  const isEarlyExit = Boolean(raw.isEarlyExit);

  const drift_score_xp = roundXp(calcDriftPointExp(driftScore, config));
  const longest_drift_xp = roundXp(
    calcLongestDriftExp(longestDriftSec, config),
  );
  const peak_speed_xp = roundXp(calcPeakSpeedExp(peakSpeed, config));

  let match_result_xp = 0;
  let win_streak_xp = 0;
  let first_match_of_day_xp = 0;
  let play_time_xp = 0;

  if (!isEarlyExit) {
    if (config.enableMatchResult) {
      match_result_xp =
        raw.outcome !== undefined
          ? roundXp(calcMatchResultExp(raw.outcome, config))
          : 0;
    }
    if (config.enableWinStreak) {
      win_streak_xp = roundXp(calcWinStreakExp(winStreak, config));
    }
    if (config.enableFirstMatchOfDay && raw.isFirstMatchOfDay) {
      first_match_of_day_xp = roundXp(config.firstMatchOfDayExp);
    }
    if (config.enablePlayTime) {
      play_time_xp = roundXp(calcPlayTimeExp(playTimeSec, config));
    }
  }

  // enableChallengeExp reserved — never included in this phase

  const total_xp =
    drift_score_xp +
    longest_drift_xp +
    peak_speed_xp +
    match_result_xp +
    win_streak_xp +
    first_match_of_day_xp +
    play_time_xp;

  const coins = Math.round(total_xp * config.softCurrencyRatio);

  return {
    drift_score: driftScore,
    drift_score_xp,
    longest_drift_sec: longestDriftSec,
    longest_drift_xp,
    peak_speed: peakSpeed,
    peak_speed_xp,
    play_time_sec: config.enablePlayTime && !isEarlyExit ? playTimeSec : 0,
    play_time_xp,
    match_result: raw.outcome ?? undefined,
    match_result_xp,
    win_streak: winStreak,
    win_streak_xp,
    first_match_of_day: Boolean(raw.isFirstMatchOfDay) && !isEarlyExit,
    first_match_of_day_xp,
    total_xp,
    coins,
  };
}
