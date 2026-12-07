import { Injectable } from '@nestjs/common';
import { ChallengeResultDto } from '../match-player-data/dto/generate-scoreboard.dto';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import {
  MatchOutcome,
  ScoreCalcInput,
  ScoreConfigConstants,
} from './types/score-config.types';
import {
  MaxDriftScoreByRoom,
  ScoreInputCaps,
} from './schemas/score-config.schema';
import { ChallengeService } from '../challenge/challenge.service';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export type RoomDriftCapKind =
  | keyof MaxDriftScoreByRoom
  | 'fallback';

export type RoomDriftCapContext = {
  roomType?: number | null;
  isPrivateRoom?: boolean | null;
};

/** Map match room fields → semantic drift-cap key. */
export function resolveRoomDriftCapKind(
  roomType?: number | null,
  isPrivateRoom?: boolean | null,
): RoomDriftCapKind {
  if (roomType === RoomType.ONLINE_ROOM) return 'online';
  if (roomType === RoomType.TRAINING) return 'training';
  if (
    roomType === RoomType.CREATED_ROOM ||
    roomType === RoomType.JOINED_ROOM
  ) {
    return isPrivateRoom === true ? 'customPrivate' : 'customPublic';
  }
  return 'fallback';
}

/** Effective maxDriftScore for a room; falls back to legacy maxDriftScore. */
export function resolveMaxDriftScore(
  caps: ScoreInputCaps,
  roomType?: number | null,
  isPrivateRoom?: boolean | null,
): number {
  const kind = resolveRoomDriftCapKind(roomType, isPrivateRoom);
  if (kind === 'fallback') {
    return caps.maxDriftScore;
  }
  const byRoom = caps.maxDriftScoreByRoom?.[kind];
  return typeof byRoom === 'number' ? byRoom : caps.maxDriftScore;
}

/** Clamps lobby score-board raw inputs to active scoreConfig caps (same as settle). */
export function clampScoreBoardInputs(
  raw: { driftScore: number; longestDriftSec: number; peakSpeed: number },
  caps: ScoreInputCaps,
  room?: RoomDriftCapContext,
) {
  const maxDrift = resolveMaxDriftScore(
    caps,
    room?.roomType,
    room?.isPrivateRoom,
  );
  return {
    drift_score: clamp(raw.driftScore, 0, maxDrift),
    longest_drift_time: clamp(raw.longestDriftSec, 0, caps.maxLongestDriftSec),
    peak_drift_speed: clamp(raw.peakSpeed, 0, caps.maxPeakSpeed),
  };
}

function roundXp(value: number): number {
  return Math.round(value);
}

/** XP from total drift points using config driftPointsPerExp ratio. */
export function calcDriftPointExp(
  driftPoints: number,
  config: ScoreConfigConstants,
): number {
  if (config.driftPointsPerExp <= 0) return 0;
  return (driftPoints / config.driftPointsPerExp) * config.driftPointExpPerUnit;
}

/** XP scaled from longest continuous drift duration. */
export function calcLongestDriftExp(
  seconds: number,
  config: ScoreConfigConstants,
): number {
  if (config.longestDriftBaseSeconds <= 0) return 0;
  return (
    (seconds / config.longestDriftBaseSeconds) * config.longestDriftExpPerSecond
  );
}

/** Non-linear XP from peak speed with exponent and cap from config. */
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

/** Flat win/loss/draw XP when match result lines are enabled. */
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

/** Highest qualifying win-streak tier bonus for the current streak count. */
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

/** XP from time spent in match when play-time rewards are enabled. */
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
  match_result: MatchOutcome | string;
  match_result_xp: number;
  win_streak: number;
  win_streak_xp: number;
  first_match_of_day: boolean;
  first_match_of_day_xp: number;
  total_challenges: number;
  challenges_xp: number;
  total_xp: number;
  coins: number;
};

@Injectable()
export class ScoreCalculatorService {
  constructor(private readonly challengeService: ChallengeService) {}

  /** Sum micro-challenge XP from client positions against config-linked challenges. */
  async calcChallengeExp(
    challenges_results: ChallengeResultDto[],
    config: ScoreConfigConstants,
  ): Promise<{ total_xp: number; total_challenges: number }> {
    const total_xps: number[] = [];

    for (const challenge_result of challenges_results) {
      const foundChallenge = config.challenges.find(
        (challenge) => challenge.code === challenge_result.challenge_code,
      );
      if (!foundChallenge) continue;

      const positionXp: number =
        challenge_result.challenge_position === 1
          ? foundChallenge.firstXp
          : challenge_result.challenge_position === 2
            ? foundChallenge.secondXp
            : foundChallenge.thirdXp;

      total_xps.push(positionXp ?? 0);
    }

    return {
      total_xp: total_xps.reduce((a, b) => a + b, 0),
      total_challenges: total_xps.length,
    } as const;
  }

  /** Full post-match scoreboard: clamp inputs, compute lines, total XP, and coins. */
  async calculateMatchScore(
    raw: ScoreCalcInput,
    config: ScoreConfigConstants,
  ): Promise<ScoreCalcResult> {
    const caps = config.inputCaps;

    const clamped = clampScoreBoardInputs(
      {
        driftScore: raw.driftScore,
        longestDriftSec: raw.longestDriftSec,
        peakSpeed: raw.peakSpeed,
      },
      caps,
      { roomType: raw.roomType, isPrivateRoom: raw.isPrivateRoom },
    );
    const driftScore = clamped.drift_score;
    const longestDriftSec = clamped.longest_drift_time;
    const peakSpeed = clamped.peak_drift_speed;
    const playTimeSec = clamp(raw.playTimeSec, 0, caps.maxPlayTimeSec);
    const winStreak = Math.max(0, Math.floor(raw.winStreak));

    const drift_score_xp = roundXp(calcDriftPointExp(driftScore, config));
    const longest_drift_xp = roundXp(
      calcLongestDriftExp(longestDriftSec, config),
    );
    const peak_speed_xp = roundXp(calcPeakSpeedExp(peakSpeed, config));

    let match_result_xp = 0;
    let win_streak_xp = 0;
    let first_match_of_day_xp = 0;
    let play_time_xp = 0;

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

    // enableChallengeExp reserved — never included in this phase
    let challenges_xp = 0,
      total_challenges = 0;

    if (config.enableChallengeExp && raw.challengesResults) {
      const challengesRes = await this.calcChallengeExp(
        raw.challengesResults,
        config,
      );
      challenges_xp = challengesRes.total_xp;
      total_challenges = challengesRes.total_challenges;
    }

    const total_xp =
      drift_score_xp +
      longest_drift_xp +
      peak_speed_xp +
      match_result_xp +
      win_streak_xp +
      first_match_of_day_xp +
      play_time_xp +
      challenges_xp;

    const coins = Math.round(total_xp * config.softCurrencyRatio);

    return {
      drift_score: driftScore,
      drift_score_xp,
      longest_drift_sec: longestDriftSec,
      longest_drift_xp,
      peak_speed: peakSpeed,
      peak_speed_xp,
      play_time_sec: config.enablePlayTime ? playTimeSec : 0,
      play_time_xp,
      match_result: config.enableMatchResult ? raw.outcome : '',
      match_result_xp,
      win_streak: config.enableWinStreak ? winStreak : 0,
      win_streak_xp,
      first_match_of_day: config.enableFirstMatchOfDay
        ? raw.isFirstMatchOfDay
        : false,
      first_match_of_day_xp,
      total_challenges,
      challenges_xp,
      total_xp,
      coins,
    };
  }
}
