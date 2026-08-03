import {
  SCORE_CONFIG_DEFAULTS,
  SCORE_GAME_MODE_IDS,
} from './score-config.defaults';
import {
  calcDriftPointExp,
  calcLongestDriftExp,
  calcPeakSpeedExp,
  calcPlayTimeExp,
  calcWinStreakExp,
  calculateMatchScore,
} from './score-calculator';
import { MatchOutcome } from './types/score-config.types';

describe('score-calculator', () => {
  const dual = SCORE_CONFIG_DEFAULTS.find(
    (c) => c.gameMode === SCORE_GAME_MODE_IDS.DriftDual,
  )!;
  const eliminate = SCORE_CONFIG_DEFAULTS.find(
    (c) => c.gameMode === SCORE_GAME_MODE_IDS.Eliminate,
  )!;

  it('awards 10 XP for 5000 drift points (Dual)', () => {
    expect(Math.round(calcDriftPointExp(5000, dual))).toBe(10);
  });

  it('awards 30 XP for 60s longest drift', () => {
    expect(Math.round(calcLongestDriftExp(60, dual))).toBe(30);
  });

  it('awards 16 XP for peak speed 120', () => {
    expect(Math.round(calcPeakSpeedExp(120, dual))).toBe(16);
  });

  it('awards 14 XP for 240s play time (Eliminate)', () => {
    expect(Math.round(calcPlayTimeExp(240, eliminate))).toBe(14);
  });

  it('picks highest qualifying win streak tier', () => {
    expect(calcWinStreakExp(3, dual)).toBe(10);
    expect(calcWinStreakExp(5, dual)).toBe(20);
    expect(calcWinStreakExp(1, dual)).toBe(0);
  });

  it('sums rounded lines and coins at softCurrencyRatio 0.1', () => {
    const result = calculateMatchScore(
      {
        driftScore: 5000,
        longestDriftSec: 60,
        peakSpeed: 120,
        playTimeSec: 0,
        outcome: MatchOutcome.WIN,
        winStreak: 5,
        isFirstMatchOfDay: true,
      },
      dual,
    );

    expect(result.total_xp).toBe(121);
    expect(result.coins).toBe(12);
    expect(result.play_time_xp).toBe(0);
  });

  it('includes play time only for Eliminate', () => {
    const result = calculateMatchScore(
      {
        driftScore: 0,
        longestDriftSec: 0,
        peakSpeed: 0,
        playTimeSec: 240,
        outcome: MatchOutcome.LOSS,
        winStreak: 0,
        isFirstMatchOfDay: false,
      },
      eliminate,
    );
    expect(result.play_time_xp).toBe(14);
    expect(result.match_result_xp).toBe(10);
  });

  it('early exit only awards drift lines', () => {
    const result = calculateMatchScore(
      {
        driftScore: 5000,
        longestDriftSec: 60,
        peakSpeed: 120,
        playTimeSec: 240,
        outcome: MatchOutcome.WIN,
        winStreak: 5,
        isFirstMatchOfDay: true,
        isEarlyExit: true,
      },
      eliminate,
    );
    expect(result.total_xp).toBe(10 + 30 + 16);
    expect(result.match_result_xp).toBe(0);
    expect(result.win_streak_xp).toBe(0);
    expect(result.first_match_of_day_xp).toBe(0);
    expect(result.play_time_xp).toBe(0);
  });
});
