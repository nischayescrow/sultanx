import { ScoreConfigStatus } from './schemas/score-config.schema';
import { ScoreConfigConstants } from './types/score-config.types';
import {
  calcDriftPointExp,
  calcLongestDriftExp,
  calcPeakSpeedExp,
  calcPlayTimeExp,
  calcWinStreakExp,
  clampScoreBoardInputs,
  resolveMaxDriftScore,
  resolveRoomDriftCapKind,
  ScoreCalculatorService,
} from './score-calculator.service';
import { MatchOutcome } from './types/score-config.types';
import { ChallengeService } from '../challenge/challenge.service';
import { DEFAULT_SCOREBOARD_LABELS } from './defaults/default-scoreboard-labels';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';

/** Fixture constants for unit tests only (admin owns live DB config). */
const baseTestConfig: ScoreConfigConstants = {
  gameMode: 'test-mode',
  version: 1,
  status: ScoreConfigStatus.ACTIVE,
  driftPointsPerExp: 500,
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
  winStreakTiers: [
    { minWins: 2, exp: 5 },
    { minWins: 3, exp: 10 },
    { minWins: 4, exp: 15 },
    { minWins: 5, exp: 20 },
  ],
  firstMatchOfDayExp: 15,
  playTimeBaseSeconds: 1,
  playTimeExpPerSecond: 0.06,
  softCurrencyRatio: 0.1,
  enableMatchResult: true,
  enableWinStreak: true,
  enableFirstMatchOfDay: true,
  enableChallengeExp: false,
  enablePlayTime: false,
  inputCaps: {
    maxDriftScore: 500000,
    maxDriftScoreByRoom: {
      online: 500000,
      customPublic: 500000,
      customPrivate: 500000,
      training: 500000,
    },
    maxPeakSpeed: 400,
    maxLongestDriftSec: 600,
    maxPlayTimeSec: 900,
  },
  labels: { ...DEFAULT_SCOREBOARD_LABELS },
  challenges: [],
};

describe('score-calculator', () => {
  const dual = baseTestConfig;
  const eliminate: ScoreConfigConstants = {
    ...baseTestConfig,
    enablePlayTime: true,
  };
  const calculator = new ScoreCalculatorService({
    findById: jest.fn(),
  } as unknown as ChallengeService);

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

  it('sums rounded lines and coins at softCurrencyRatio 0.1', async () => {
    const result = await calculator.calculateMatchScore(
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

  it('includes play time only when enablePlayTime', async () => {
    const result = await calculator.calculateMatchScore(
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

  it('still applies match/play-time lines while early-exit flag is not gated in calculator', async () => {
    const result = await calculator.calculateMatchScore(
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
    expect(result.drift_score_xp).toBe(10);
    expect(result.longest_drift_xp).toBe(30);
    expect(result.peak_speed_xp).toBe(16);
    expect(result.play_time_sec).toBe(240);
    expect(result.play_time_xp).toBe(14);
    expect(result.first_match_of_day).toBe(true);
    expect(result.first_match_of_day_xp).toBe(15);
  });

  it('clampScoreBoardInputs clamps to inputCaps', () => {
    const result = clampScoreBoardInputs(
      { driftScore: 999999, longestDriftSec: 900, peakSpeed: 500 },
      dual.inputCaps,
    );
    expect(result).toEqual({
      drift_score: 500000,
      longest_drift_time: 600,
      peak_drift_speed: 400,
    });
  });

  it('clampScoreBoardInputs leaves in-range values unchanged', () => {
    const result = clampScoreBoardInputs(
      { driftScore: 4588, longestDriftSec: 9.5, peakSpeed: 120 },
      dual.inputCaps,
    );
    expect(result).toEqual({
      drift_score: 4588,
      longest_drift_time: 9.5,
      peak_drift_speed: 120,
    });
  });

  it('resolveRoomDriftCapKind maps roomType + isPrivateRoom', () => {
    expect(resolveRoomDriftCapKind(RoomType.ONLINE_ROOM, false)).toBe('online');
    expect(resolveRoomDriftCapKind(RoomType.CREATED_ROOM, false)).toBe(
      'customPublic',
    );
    expect(resolveRoomDriftCapKind(RoomType.JOINED_ROOM, false)).toBe(
      'customPublic',
    );
    expect(resolveRoomDriftCapKind(RoomType.CREATED_ROOM, true)).toBe(
      'customPrivate',
    );
    expect(resolveRoomDriftCapKind(RoomType.JOINED_ROOM, true)).toBe(
      'customPrivate',
    );
    expect(resolveRoomDriftCapKind(RoomType.TRAINING, false)).toBe('training');
    expect(resolveRoomDriftCapKind(undefined, false)).toBe('fallback');
  });

  it('resolveMaxDriftScore picks room key and falls back to maxDriftScore', () => {
    const caps = {
      ...dual.inputCaps,
      maxDriftScore: 111,
      maxDriftScoreByRoom: {
        online: 1000,
        customPublic: 2000,
        customPrivate: 3000,
        training: 4000,
      },
    };
    expect(resolveMaxDriftScore(caps, RoomType.ONLINE_ROOM, false)).toBe(1000);
    expect(resolveMaxDriftScore(caps, RoomType.CREATED_ROOM, false)).toBe(2000);
    expect(resolveMaxDriftScore(caps, RoomType.JOINED_ROOM, true)).toBe(3000);
    expect(resolveMaxDriftScore(caps, RoomType.TRAINING, false)).toBe(4000);
    expect(resolveMaxDriftScore(caps, undefined, false)).toBe(111);
    expect(
      resolveMaxDriftScore(
        { ...caps, maxDriftScoreByRoom: undefined as never },
        RoomType.ONLINE_ROOM,
        false,
      ),
    ).toBe(111);
  });

  it('clampScoreBoardInputs uses room-specific maxDriftScore', () => {
    const caps = {
      ...dual.inputCaps,
      maxDriftScore: 500000,
      maxDriftScoreByRoom: {
        online: 1000,
        customPublic: 2000,
        customPrivate: 3000,
        training: 4000,
      },
    };
    expect(
      clampScoreBoardInputs(
        { driftScore: 99999, longestDriftSec: 1, peakSpeed: 1 },
        caps,
        { roomType: RoomType.ONLINE_ROOM, isPrivateRoom: false },
      ).drift_score,
    ).toBe(1000);
    expect(
      clampScoreBoardInputs(
        { driftScore: 99999, longestDriftSec: 1, peakSpeed: 1 },
        caps,
        { roomType: RoomType.CREATED_ROOM, isPrivateRoom: true },
      ).drift_score,
    ).toBe(3000);
    expect(
      clampScoreBoardInputs(
        { driftScore: 99999, longestDriftSec: 900, peakSpeed: 500 },
        caps,
        { roomType: RoomType.TRAINING, isPrivateRoom: false },
      ),
    ).toEqual({
      drift_score: 4000,
      longest_drift_time: 600,
      peak_drift_speed: 400,
    });
  });

  it('calculateMatchScore clamps drift via room cap', async () => {
    const config: ScoreConfigConstants = {
      ...dual,
      inputCaps: {
        ...dual.inputCaps,
        maxDriftScoreByRoom: {
          online: 500,
          customPublic: 500000,
          customPrivate: 500000,
          training: 500000,
        },
      },
    };
    const result = await calculator.calculateMatchScore(
      {
        driftScore: 5000,
        longestDriftSec: 0,
        peakSpeed: 0,
        playTimeSec: 0,
        outcome: MatchOutcome.LOSS,
        winStreak: 0,
        isFirstMatchOfDay: false,
        roomType: RoomType.ONLINE_ROOM,
        isPrivateRoom: false,
      },
      config,
    );
    expect(result.drift_score).toBe(500);
    expect(result.drift_score_xp).toBe(1);
  });

  it('calcChallengeExp skips inactive or unknown challenge codes', async () => {
    const config: ScoreConfigConstants = {
      ...dual,
      enableChallengeExp: true,
      challenges: [
        {
          code: 'C1',
          firstXp: 20,
          secondXp: 10,
          thirdXp: 5,
        } as ScoreConfigConstants['challenges'][number],
      ],
    };

    const result = await calculator.calcChallengeExp(
      [
        { challenge_code: 'C1', challenge_position: 1 },
        { challenge_code: 'DISABLED', challenge_position: 1 },
      ],
      config,
    );

    expect(result).toEqual({ total_xp: 20, total_challenges: 1 });
  });
});
