import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MatchPlayerDataService } from './match-player-data.service';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { MatchHistoryService } from '../match-history/match-history.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { ScoreConfigService } from '../score-config/score-config.service';
import { ScoreCalculatorService } from '../score-config/score-calculator.service';
import { RankMatchSettleService } from '../player-rank-state/rank-match-settle.service';
import { MissionEvaluatorService } from '../mission/mission-evaluator.service';
import { CrewSeasonScoreService } from '../crew-season-score/crew-season-score.service';
import { MatchOutcome } from '../score-config/types/score-config.types';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { DEFAULT_SCOREBOARD_LABELS } from '../score-config/defaults/default-scoreboard-labels';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  UserStateGameMode,
} from './schemas/match-players-data.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const MATCH_ID = '507f1f77bcf86cd799439012';
const PLAYER_ROW_ID = '507f1f77bcf86cd799439013';
const GAME_MODE_ID = '507f1f77bcf86cd799439014';
const CALLER_PLAYER_ID = '1000000001';
const RIVAL_PLAYER_ID = '1000000002';

const PRE_MATCH_LEVEL = {
  level: 3,
  current_xp: 450,
  level_target: 600,
  currentBase_XP: 300,
  xpFillImage_Percentage: 0.5,
};

const EXPECTED_LABELS = {
  drift_score: 'Drift Point',
  longest_drift_sec: 'Longest Drift',
  peak_speed: 'Peak Drift Speed',
  play_time_sec: 'Play Time',
  match_result: 'Match Result',
  win_streak: 'Win Streak',
  first_match_of_day: 'First Match Of The Day',
  challenge_rewards: 'Challenge Rewards',
  total_xp: 'TOTAL XP',
  coins: 'YOU EARNED',
  level_progress: 'LEVEL PROGRESS',
  level: 'Level',
  reward_title: 'REWARDS',
};

const SCORED = {
  drift_score: 100,
  drift_score_xp: 10,
  longest_drift_sec: 5,
  longest_drift_xp: 2,
  peak_speed: 180,
  peak_speed_xp: 4,
  play_time_sec: 120,
  play_time_xp: 1,
  match_result: MatchOutcome.WIN,
  match_result_xp: 30,
  win_streak: 0,
  win_streak_xp: 0,
  first_match_of_day: true,
  first_match_of_day_xp: 15,
  total_challenges: 0,
  challenges_xp: 0,
  total_xp: 62,
  coins: 6,
};

const LOBBY_PLAYERS = [
  {
    player_name: 'You',
    playerId: CALLER_PLAYER_ID,
    drift_score: 100,
    peak_drift_speed: 180,
    longest_drift_time: 5,
    equipped_avatar: 1,
    equipped_avatarFrame: 2,
  },
];

describe('MatchPlayerDataService settlement flow (unit)', () => {
  let service: MatchPlayerDataService;

  const matchPlayerDataRepo = {
    findLatestUnsettledByUserAndMatch: jest.fn(),
    findLatestByUserAndMatch: jest.fn(),
    upsertByUserAndMatch: jest.fn(),
    create: jest.fn(),
    claimSettle: jest.fn(),
    update: jest.fn(),
    findByMatchId: jest.fn().mockResolvedValue([]),
    findByUserId: jest.fn().mockResolvedValue([]),
    getWinStreakForGameMode: jest.fn().mockResolvedValue(0),
    isFirstMatchOfDayForGameMode: jest.fn().mockResolvedValue(true),
    findProfileRows: jest.fn().mockResolvedValue([]),
  };

  const matchHistoryService = {
    findById: jest.fn().mockResolvedValue({
      _id: MATCH_ID,
      gameMode: GAME_MODE_ID,
      scoreboard: [],
    }),
    replaceLobbyScoreboard: jest.fn().mockResolvedValue(undefined),
  };

  const userService = {
    getScoreboardLevelSnapshot: jest.fn().mockResolvedValue(PRE_MATCH_LEVEL),
    applyMatchWalletInc: jest.fn().mockResolvedValue(undefined),
    recordCompletedMatch: jest.fn().mockResolvedValue(true),
    setLiveStatus: jest.fn().mockResolvedValue(undefined),
    findById: jest.fn().mockResolvedValue({
      data: { id: CALLER_PLAYER_ID, first_name: 'RealCallerName' },
    }),
    existsByPlayerId: jest.fn().mockResolvedValue({ _id: USER_ID }),
  };

  const achmProgressService = {
    updateAchievement: jest.fn().mockResolvedValue({ userAchieved: [] }),
  };

  const leaderboardService = {
    applyRankXpDelta: jest.fn().mockResolvedValue(undefined),
  };

  const gameModeService = {
    getIdentityById: jest.fn().mockResolvedValue('FreeToPlay'),
    findById: jest
      .fn()
      .mockImplementation((_id: string) =>
        Promise.resolve({ data: { identity: 'FreeToPlay' } }),
      ),
    findByIdentity: jest.fn().mockResolvedValue({
      _id: GAME_MODE_ID,
      players: 4,
    }),
  };

  const rankMatchSettleService = {
    applyForSettledMatch: jest.fn().mockResolvedValue(null),
  };

  const missionEvaluatorService = {
    applyForSettledMatch: jest.fn().mockResolvedValue({ missionPopUp: [] }),
  };

  const crewSeasonScoreService = {
    addMatchRankXp: jest.fn().mockResolvedValue(undefined),
  };

  const scoreConfigService = {
    getActive: jest.fn().mockResolvedValue({
      gameMode: GAME_MODE_ID,
      labels: { ...DEFAULT_SCOREBOARD_LABELS },
      challenges: [{ code: 'C1', firstXp: 10, secondXp: 5, thirdXp: 2 }],
      inputCaps: {
        maxDriftScore: 100000,
        maxDriftScoreByRoom: {
          online: 100000,
          customPublic: 100000,
          customPrivate: 100000,
          training: 100000,
        },
        maxPeakSpeed: 400,
        maxLongestDriftSec: 600,
        maxPlayTimeSec: 300,
      },
    }),
  };

  const gameSettService = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };

  const localService = {
    translate: jest.fn(
      (field: { en?: string; ar?: string }, lang: Language) => {
        if (!field) return '';
        return (
          (lang === Language.ARABIC ? field.ar : field.en) ?? field.en ?? ''
        );
      },
    ),
    translateByI18: jest.fn((key: string, lang: Language) => {
      const map: Record<string, { en: string; ar: string }> = {
        'common.MATCH_WIN': { en: 'WIN', ar: 'فوز' },
        'common.MATCH_LOSS': { en: 'LOSS', ar: 'خسارة' },
        'common.MATCH_DRAW': { en: 'DRAW', ar: 'تعادل' },
        'common.MATCH_ELIMINATED': { en: 'ELIMINATED', ar: 'مستبعد' },
        'common.MatchSettledSuccessfully': {
          en: 'Match settled successfully',
          ar: 'تم تسوية المباراة بنجاح',
        },
        'common.MatchAlreadySettled': {
          en: 'Match already settled',
          ar: 'المباراة تمت تسويتها بالفعل',
        },
      };
      const entry = map[key];
      if (!entry) return key;
      return lang === Language.ARABIC ? entry.ar : entry.en;
    }),
  };

  const scoreCalculatorService = {
    calculateMatchScore: jest.fn().mockResolvedValue(SCORED),
  };

  const redisService = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    delPattern: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    gameModeService.getIdentityById.mockReset();
    gameModeService.getIdentityById.mockResolvedValue('FreeToPlay');
    gameModeService.findById.mockReset();
    gameModeService.findById.mockImplementation((_id: string) =>
      Promise.resolve({ data: { identity: 'FreeToPlay' } }),
    );

    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValue({
      _id: PLAYER_ROW_ID,
      settled: false,
      roomType: 0,
      isPrivateRoom: false,
    });
    matchPlayerDataRepo.claimSettle.mockResolvedValue({
      _id: PLAYER_ROW_ID,
      settled: true,
      roomType: 0,
    });
    matchPlayerDataRepo.update.mockResolvedValue({
      _id: PLAYER_ROW_ID,
      settled: true,
      rankXP: 0,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchPlayerDataService,
        { provide: MatchPlayerDataRepository, useValue: matchPlayerDataRepo },
        { provide: GamemodeService, useValue: gameModeService },
        { provide: UserService, useValue: userService },
        { provide: MatchHistoryService, useValue: matchHistoryService },
        { provide: RecentPlayerService, useValue: {} },
        { provide: LeaderboardService, useValue: leaderboardService },
        { provide: AchievementProgressService, useValue: achmProgressService },
        { provide: GameSettingService, useValue: gameSettService },
        { provide: LocalizationService, useValue: localService },
        { provide: RedisService, useValue: redisService },
        { provide: ScoreConfigService, useValue: scoreConfigService },
        { provide: ScoreCalculatorService, useValue: scoreCalculatorService },
        { provide: RankMatchSettleService, useValue: rankMatchSettleService },
        {
          provide: MissionEvaluatorService,
          useValue: missionEvaluatorService,
        },
        { provide: CrewSeasonScoreService, useValue: crewSeasonScoreService },
      ],
    }).compile();

    service = module.get<MatchPlayerDataService>(MatchPlayerDataService);
  });

  it('rejects settle when match_id is missing', async () => {
    await expect(
      service.savePlayerMatchData(USER_ID, {}),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects settle when join stub is missing', async () => {
    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValueOnce(
      null,
    );
    matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce(null);

    await expect(
      service.savePlayerMatchData(USER_ID, { match_id: MATCH_ID }),
    ).rejects.toThrow(/join match before settling/i);
  });

  it('returns idempotent response when row is already settled', async () => {
    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValueOnce(
      null,
    );
    matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
      _id: PLAYER_ROW_ID,
      settled: true,
    });

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
    });

    expect(res).toEqual({
      message: 'Match already settled',
    });
    expect(matchPlayerDataRepo.claimSettle).not.toHaveBeenCalled();
    expect(scoreCalculatorService.calculateMatchScore).not.toHaveBeenCalled();
  });

  it('echoes clamped players on already settled when lobby rows sent', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'Eliminate' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('Eliminate');
    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValueOnce(
      null,
    );
    matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
      _id: PLAYER_ROW_ID,
      settled: true,
    });

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      players: [
        {
          player_name: 'You',
          playerId: CALLER_PLAYER_ID,
          drift_score: 1856,
          peak_drift_speed: 84,
          longest_drift_time: 5.2,
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
      ],
    });

    expect(res).toEqual({
      message: 'Match already settled',
      players: [
        {
          player_name: 'You',
          playerId: CALLER_PLAYER_ID,
          drift_score: 1856,
          peak_drift_speed: 84,
          longest_drift_time: 5.2,
          equipped_avatar: 0,
          equipped_avatarFrame: 0,
        },
      ],
    });
  });

  it('returns clamped lobby players with rewards scoreBoard on settle', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'Eliminate' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('Eliminate');

    const lobbyPlayers = [
      {
        player_name: 'Dragrty4567vw',
        playerId: 'AI',
        drift_score: 4588,
        peak_drift_speed: 120,
        longest_drift_time: 9.5,
      },
      {
        player_name: 'You',
        playerId: CALLER_PLAYER_ID,
        drift_score: 1856,
        peak_drift_speed: 84,
        longest_drift_time: 5.2,
      },
    ];

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      players: lobbyPlayers,
      position: 2,
      finish_time: 120,
      drift_score: 1856,
      peak_drift_speed: 84,
      longest_drift_time: 5.2,
      dnf_reason: 0,
    });

    expect(res).toMatchObject({
      message: 'Match settled successfully',
      players: lobbyPlayers,
      scoreBoard: expect.objectContaining({
        total_xp: SCORED.total_xp,
        coins: SCORED.coins,
      }),
    });
  });

  it('rejects DriftDual settle without players array', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');

    await expect(
      service.savePlayerMatchData(USER_ID, {
        match_id: MATCH_ID,
        position: 1,
        drift_score: 100,
        dnf_reason: 0,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects DriftDual settle with empty players array', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');

    await expect(
      service.savePlayerMatchData(USER_ID, {
        match_id: MATCH_ID,
        position: 1,
        drift_score: 100,
        dnf_reason: 0,
        players: [],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns clamped single lobby player on DriftDual settle', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');

    const lobbyPlayer = {
      player_name: 'You',
      playerId: CALLER_PLAYER_ID,
      drift_score: 1856,
      peak_drift_speed: 84,
      longest_drift_time: 5.2,
      equipped_avatar: 1,
      equipped_avatarFrame: 2,
    };

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      drift_score: 1856,
      peak_drift_speed: 84,
      longest_drift_time: 5.2,
      dnf_reason: 0,
      players: [lobbyPlayer],
    });

    expect(res).toMatchObject({
      message: 'Match settled successfully',
      players: [lobbyPlayer],
    });
  });

  it('ignores players sent in FreeToPlay mode', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'FreeToPlay' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('FreeToPlay');

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      players: [
        {
          player_name: 'You',
          playerId: CALLER_PLAYER_ID,
          drift_score: 100,
          peak_drift_speed: 80,
          longest_drift_time: 5,
        },
      ],
      position: 1,
      drift_score: 100,
      dnf_reason: 0,
    });

    expect(res).toMatchObject({
      message: 'Match settled successfully',
      scoreBoard: expect.objectContaining({
        total_xp: SCORED.total_xp,
      }),
    });
    expect(res).not.toHaveProperty('players');
  });

  it('clamps lobby players above score config caps on settle', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      players: [
        {
          player_name: 'OverCap',
          playerId: CALLER_PLAYER_ID,
          drift_score: 999999,
          peak_drift_speed: 500,
          longest_drift_time: 900,
        },
      ],
      position: 1,
      drift_score: 999999,
      peak_drift_speed: 500,
      longest_drift_time: 900,
    });

    expect(res.players).toEqual([
      {
        player_name: 'OverCap',
        playerId: CALLER_PLAYER_ID,
        drift_score: 100000,
        peak_drift_speed: 400,
        longest_drift_time: 600,
        equipped_avatar: 0,
        equipped_avatarFrame: 0,
      },
    ]);
    expect(matchHistoryService.replaceLobbyScoreboard).toHaveBeenCalled();
  });

  it('settles row, attaches pre-match scoreBoard, and runs progression side-effects', async () => {
    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      finish_time: 120,
      xp: 10,
      coins: 5,
      drift_score: 100,
      peak_drift_speed: 180,
      longest_drift_time: 5,
      dnf_reason: 0,
    });

    expect(userService.getScoreboardLevelSnapshot).toHaveBeenCalledWith(
      USER_ID,
    );
    expect(matchPlayerDataRepo.getWinStreakForGameMode).toHaveBeenCalledWith(
      USER_ID,
      GAME_MODE_ID,
      MATCH_ID,
    );
    expect(
      matchPlayerDataRepo.isFirstMatchOfDayForGameMode,
    ).toHaveBeenCalledWith(USER_ID, GAME_MODE_ID, MATCH_ID);
    expect(scoreCalculatorService.calculateMatchScore).toHaveBeenCalledWith(
      expect.objectContaining({
        driftScore: 100,
        longestDriftSec: 5,
        peakSpeed: 180,
        playTimeSec: 120,
        winStreak: 1,
        isFirstMatchOfDay: true,
      }),
      expect.any(Object),
    );
    expect(matchPlayerDataRepo.claimSettle).toHaveBeenCalledWith(
      PLAYER_ROW_ID,
      expect.objectContaining({
        driftScore: 100,
        xp: SCORED.total_xp,
        coins: SCORED.coins,
        rankXP: 0,
      }),
    );
    expect(achmProgressService.updateAchievement).toHaveBeenCalled();
    expect(userService.applyMatchWalletInc).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        totalXp: SCORED.total_xp,
        totalCoins: SCORED.coins,
        totalDriftScore: 100,
      }),
      expect.any(Object),
    );
    // FreeToPlay settle is not ranked — RankXP leaderboard must not update.
    expect(leaderboardService.applyRankXpDelta).not.toHaveBeenCalled();
    expect(crewSeasonScoreService.addMatchRankXp).not.toHaveBeenCalled();
    expect(matchPlayerDataRepo.update).not.toHaveBeenCalled();
    expect(res).toMatchObject({
      message: 'Match settled successfully',
      scoreBoard: {
        ...SCORED,
        level: PRE_MATCH_LEVEL.level,
        current_xp: PRE_MATCH_LEVEL.current_xp,
        level_target: PRE_MATCH_LEVEL.level_target,
        xpFillImage_Percentage: PRE_MATCH_LEVEL.xpFillImage_Percentage,
        labels: EXPECTED_LABELS,
      },
    });
    expect(res.scoreBoard).not.toHaveProperty('currentBase_XP');
    expect(gameSettService.getUserLang).toHaveBeenCalledWith(USER_ID);
  });

  it('resolves Arabic scoreBoard.labels from ScoreConfig LocalizedText', async () => {
    gameSettService.getUserLang.mockResolvedValueOnce(Language.ARABIC);

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      drift_score: 100,
      dnf_reason: 0,
    });

    expect(res.scoreBoard.labels.drift_score).toBe('نقطة الدريفت');
    expect(res.scoreBoard.labels.coins).toBe('لقد حصلت على');
    expect(res.scoreBoard.labels.level).toBe('المستوى');
    expect(res.scoreBoard.match_result).toBe('فوز');
  });

  describe('findByUserId position localization', () => {
    const createdAt = new Date('2026-01-15T12:00:00.000Z');

    it('returns English WIN/LOSS for DriftDual when user lang is en', async () => {
      matchPlayerDataRepo.findByUserId.mockResolvedValueOnce([
        {
          id: PLAYER_ROW_ID,
          match_id: MATCH_ID,
          position: 1,
          dnf_reason: 0,
          drift_score: 100,
          rankXP: 10,
          longest_drift_time: 5,
          peak_drift_speed: 180,
          createdAt,
        },
        {
          id: '507f1f77bcf86cd799439099',
          match_id: MATCH_ID,
          position: 2,
          dnf_reason: 0,
          drift_score: 50,
          rankXP: 0,
          longest_drift_time: 2,
          peak_drift_speed: 90,
          createdAt,
        },
      ]);

      const res = await service.findByUserId(
        USER_ID,
        FindByUserRoomType.ONLINE,
        FindByUserGameMode.DRIFT_DUAL,
      );

      expect(gameSettService.getUserLang).toHaveBeenCalledWith(USER_ID);
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.MATCH_WIN',
        Language.ENGLISH,
      );
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.MATCH_LOSS',
        Language.ENGLISH,
      );
      expect(res.data[0].position).toBe('WIN');
      expect(res.data[1].position).toBe('LOSS');
    });

    it('returns Arabic فوز/خسارة for DriftDual when user lang is ar', async () => {
      gameSettService.getUserLang.mockResolvedValueOnce(Language.ARABIC);
      matchPlayerDataRepo.findByUserId.mockResolvedValueOnce([
        {
          id: PLAYER_ROW_ID,
          match_id: MATCH_ID,
          position: 1,
          dnf_reason: 0,
          drift_score: 100,
          rankXP: 10,
          longest_drift_time: 5,
          peak_drift_speed: 180,
          createdAt,
        },
        {
          id: '507f1f77bcf86cd799439099',
          match_id: MATCH_ID,
          position: 2,
          dnf_reason: 2,
          drift_score: 50,
          rankXP: 0,
          longest_drift_time: 2,
          peak_drift_speed: 90,
          createdAt,
        },
      ]);

      const res = await service.findByUserId(
        USER_ID,
        FindByUserRoomType.ONLINE,
        FindByUserGameMode.DRIFT_DUAL,
      );

      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.MATCH_WIN',
        Language.ARABIC,
      );
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.MATCH_LOSS',
        Language.ARABIC,
      );
      expect(res.data[0].position).toBe('فوز');
      expect(res.data[1].position).toBe('خسارة');
    });

    it('keeps place string x/y unlocalized for Eliminate non-first place', async () => {
      gameSettService.getUserLang.mockResolvedValueOnce(Language.ARABIC);
      gameModeService.findByIdentity.mockResolvedValueOnce({
        _id: GAME_MODE_ID,
        players: 4,
      });
      matchPlayerDataRepo.findByUserId.mockResolvedValueOnce([
        {
          id: PLAYER_ROW_ID,
          match_id: MATCH_ID,
          position: 2,
          dnf_reason: 0,
          drift_score: 100,
          rankXP: 5,
          longest_drift_time: 5,
          peak_drift_speed: 180,
          createdAt,
        },
      ]);

      const res = await service.findByUserId(
        USER_ID,
        FindByUserRoomType.ONLINE,
        FindByUserGameMode.ELIMINATE,
      );

      expect(res.data[0].position).toBe('2/4');
    });
  });

  it('localizes scoreBoard.match_result LOSS via i18n for Arabic', async () => {
    gameSettService.getUserLang.mockResolvedValueOnce(Language.ARABIC);
    scoreCalculatorService.calculateMatchScore.mockResolvedValueOnce({
      ...SCORED,
      match_result: MatchOutcome.LOSS,
    });

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 2,
      drift_score: 100,
      dnf_reason: 0,
    });

    expect(res.scoreBoard.match_result).toBe('خسارة');
    expect(localService.translateByI18).toHaveBeenCalledWith(
      'common.MATCH_LOSS',
      Language.ARABIC,
    );
  });

  it('returns rankPopUp on DriftDual settle when rank promote rewards grant', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');
    matchPlayerDataRepo.findByMatchId.mockResolvedValueOnce([
      { userId: USER_ID, driftScore: 100, position: 1 },
    ]);
    rankMatchSettleService.applyForSettledMatch.mockResolvedValueOnce({
      rankXpDelta: 40,
      current: { rank: 5, rankXp: 40 },
      rankPopUp: {
        current_rank: 5,
        rank_name: 'Saqr',
        assetType: 'name_frame',
        assetId: 12001,
        assetName: 'NAME FRAME',
      },
    });

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      finish_time: 120,
      drift_score: 100,
      peak_drift_speed: 180,
      longest_drift_time: 5,
      dnf_reason: 0,
      players: LOBBY_PLAYERS,
    });

    expect(rankMatchSettleService.applyForSettledMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        isPrivateRoom: false,
        userLang: Language.ENGLISH,
      }),
    );
    expect(leaderboardService.applyRankXpDelta).toHaveBeenCalledWith(
      USER_ID,
      GAME_MODE_ID,
      40,
    );
    expect(crewSeasonScoreService.addMatchRankXp).toHaveBeenCalledWith(
      USER_ID,
      40,
    );
    expect(matchPlayerDataRepo.update).toHaveBeenCalledWith(PLAYER_ROW_ID, {
      rankXP: 40,
    });
    expect(res).toMatchObject({
      message: 'Match settled successfully',
      rankPopUp: {
        current_rank: 5,
        rank_name: 'Saqr',
        assetType: 'name_frame',
        assetId: 12001,
        assetName: 'NAME FRAME',
      },
    });
    expect(res).not.toHaveProperty('rankProgress');
  });

  it('skips leaderboard RankXP subtract when loss delta and previous rankXp is 0', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');
    matchPlayerDataRepo.findByMatchId.mockResolvedValueOnce([
      { userId: USER_ID, driftScore: 100, position: 2 },
    ]);
    rankMatchSettleService.applyForSettledMatch.mockResolvedValueOnce({
      rankXpDelta: -15,
      previous: { rank: 6, subTier: 0, rankXp: 0 },
      current: { rank: 6, rankXp: 0 },
      events: [],
    });

    await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 2,
      finish_time: 120,
      drift_score: 100,
      peak_drift_speed: 180,
      longest_drift_time: 5,
      dnf_reason: 0,
      players: LOBBY_PLAYERS,
    });

    expect(matchPlayerDataRepo.update).toHaveBeenCalledWith(PLAYER_ROW_ID, {
      rankXP: -15,
    });
    expect(leaderboardService.applyRankXpDelta).not.toHaveBeenCalled();
    expect(crewSeasonScoreService.addMatchRankXp).toHaveBeenCalledWith(
      USER_ID,
      -15,
    );
  });

  it('clamps leaderboard RankXP loss to XP actually removed from the bar', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');
    matchPlayerDataRepo.findByMatchId.mockResolvedValueOnce([
      { userId: USER_ID, driftScore: 100, position: 2 },
    ]);
    rankMatchSettleService.applyForSettledMatch.mockResolvedValueOnce({
      rankXpDelta: -30,
      previous: { rank: 6, subTier: 0, rankXp: 8 },
      current: { rank: 6, rankXp: 0 },
      events: [],
    });

    await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 2,
      finish_time: 120,
      drift_score: 100,
      peak_drift_speed: 180,
      longest_drift_time: 5,
      dnf_reason: 0,
      players: LOBBY_PLAYERS,
    });

    expect(matchPlayerDataRepo.update).toHaveBeenCalledWith(PLAYER_ROW_ID, {
      rankXP: -30,
    });
    expect(leaderboardService.applyRankXpDelta).toHaveBeenCalledWith(
      USER_ID,
      GAME_MODE_ID,
      -8,
    );
    expect(crewSeasonScoreService.addMatchRankXp).toHaveBeenCalledWith(
      USER_ID,
      -30,
    );
  });

  it('private-room DriftDual settle skips RankXP persist and ladder', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');
    matchPlayerDataRepo.claimSettle.mockResolvedValueOnce({
      _id: PLAYER_ROW_ID,
      settled: true,
      roomType: 0,
      isPrivateRoom: true,
    });
    rankMatchSettleService.applyForSettledMatch.mockResolvedValueOnce(null);

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      finish_time: 120,
      drift_score: 100,
      dnf_reason: 0,
      players: LOBBY_PLAYERS,
    });

    expect(rankMatchSettleService.applyForSettledMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        gameModeIdentity: 'DriftDual',
        roomType: 0,
        isPrivateRoom: true,
      }),
    );
    // Room System R2: the mission evaluator sees the private room too
    expect(missionEvaluatorService.applyForSettledMatch).toHaveBeenCalledWith(
      expect.objectContaining({ roomType: 0, isPrivateRoom: true }),
    );
    expect(matchPlayerDataRepo.update).not.toHaveBeenCalled();
    expect(leaderboardService.applyRankXpDelta).not.toHaveBeenCalled();
    expect(crewSeasonScoreService.addMatchRankXp).not.toHaveBeenCalled();
    expect(res.message).toBe('Match settled successfully');
    expect(res.rankPopUp).toBeUndefined();
  });

  it('custom-room DriftDual settle (roomType 1/2) skips RankXP persist and ladder', async () => {
    gameModeService.findById.mockResolvedValueOnce({
      data: { identity: 'DriftDual' },
    });
    gameModeService.getIdentityById.mockResolvedValueOnce('DriftDual');
    matchPlayerDataRepo.claimSettle.mockResolvedValueOnce({
      _id: PLAYER_ROW_ID,
      settled: true,
      roomType: 1,
      isPrivateRoom: false,
    });
    rankMatchSettleService.applyForSettledMatch.mockResolvedValueOnce(null);

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      finish_time: 120,
      drift_score: 100,
      dnf_reason: 0,
      players: LOBBY_PLAYERS,
    });

    expect(rankMatchSettleService.applyForSettledMatch).toHaveBeenCalledWith(
      expect.objectContaining({
        gameModeIdentity: 'DriftDual',
        roomType: 1,
        isPrivateRoom: false,
      }),
    );
    expect(matchPlayerDataRepo.update).not.toHaveBeenCalled();
    expect(leaderboardService.applyRankXpDelta).not.toHaveBeenCalled();
    expect(crewSeasonScoreService.addMatchRankXp).not.toHaveBeenCalled();
    expect(res.message).toBe('Match settled successfully');
    expect(res.rankPopUp).toBeUndefined();
  });

  it('returns userAchieved when achievements unlock on settle', async () => {
    const unlocked = [
      {
        taskKey: 'winDuels',
        achm_name: 'First Win',
        requiredTask: 'Win duels',
        tier: 1,
        requireAmount: 1,
        assetName: 'coins',
        assetId: 1001,
        assetType: 'currency',
      },
    ];
    achmProgressService.updateAchievement.mockResolvedValueOnce({
      userAchieved: unlocked,
    });

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      drift_score: 100,
      dnf_reason: 0,
    });

    expect(achmProgressService.updateAchievement).toHaveBeenCalled();
    expect(res).toMatchObject({
      message: 'Match settled successfully',
      userAchieved: unlocked,
    });
  });

  it('returns levelPopUp when scoreboard XP causes level-up', async () => {
    const levelPopUp = {
      current_level: 4,
      assetType: 'currency',
      assetId: 1001,
      amt_text: '+50',
    };
    userService.applyMatchWalletInc.mockResolvedValueOnce(levelPopUp);

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      xp: 999,
      coins: 999,
      drift_score: 100,
      dnf_reason: 0,
    });

    expect(userService.applyMatchWalletInc).toHaveBeenCalledWith(
      USER_ID,
      expect.objectContaining({
        totalXp: SCORED.total_xp,
        totalCoins: SCORED.coins,
      }),
      expect.any(Object),
    );
    expect(res).toMatchObject({
      message: 'Match settled successfully',
      levelPopUp,
      scoreBoard: expect.objectContaining({
        total_xp: SCORED.total_xp,
        coins: SCORED.coins,
      }),
    });
  });

  it('persists microChlWon and marks early exit from dnf_reason', async () => {
    await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 2,
      drift_score: 50,
      dnf_reason: 2,
      microChlWon: [{ challenge_code: 'C1', challenge_position: 1 }],
      finish_time: 30,
      peak_drift_speed: 90,
    });

    expect(scoreCalculatorService.calculateMatchScore).toHaveBeenCalledWith(
      expect.objectContaining({
        isEarlyExit: true,
        challengesResults: [{ challenge_code: 'C1', challenge_position: 1 }],
      }),
      expect.any(Object),
    );
    expect(matchPlayerDataRepo.claimSettle).toHaveBeenCalledWith(
      PLAYER_ROW_ID,
      expect.objectContaining({
        dnfReason: 2,
        microChlWon: [{ challenge_code: 'C1', challenge_position: 1 }],
        xp: SCORED.total_xp,
        coins: SCORED.coins,
      }),
    );
  });

  it('ignores inactive microChlWon codes during settlement', async () => {
    await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      drift_score: 50,
      microChlWon: [
        { challenge_code: 'C1', challenge_position: 1 },
        { challenge_code: 'INACTIVE', challenge_position: 1 },
      ],
    });

    expect(scoreCalculatorService.calculateMatchScore).toHaveBeenCalledWith(
      expect.objectContaining({
        challengesResults: [{ challenge_code: 'C1', challenge_position: 1 }],
      }),
      expect.any(Object),
    );
    expect(matchPlayerDataRepo.claimSettle).toHaveBeenCalledWith(
      PLAYER_ROW_ID,
      expect.objectContaining({
        microChlWon: [{ challenge_code: 'C1', challenge_position: 1 }],
      }),
    );
  });

  it('returns idempotent response when atomic claim loses race', async () => {
    matchPlayerDataRepo.claimSettle.mockResolvedValueOnce(null);

    const res = await service.savePlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      xp: 10,
      coins: 5,
      drift_score: 100,
    });

    expect(res).toEqual({
      message: 'Match already settled',
    });
    expect(achmProgressService.updateAchievement).not.toHaveBeenCalled();
    expect(userService.recordCompletedMatch).not.toHaveBeenCalled();
  });

  describe('completedMatches (M02 A1)', () => {
    it('counts a finished match once with its matchId', async () => {
      await service.savePlayerMatchData(USER_ID, {
        match_id: MATCH_ID,
        dnf_reason: 0,
      });

      expect(userService.recordCompletedMatch).toHaveBeenCalledTimes(1);
      expect(userService.recordCompletedMatch).toHaveBeenCalledWith(
        USER_ID,
        MATCH_ID,
      );
    });

    it('counts a settle without dnf_reason as finished', async () => {
      await service.savePlayerMatchData(USER_ID, { match_id: MATCH_ID });

      expect(userService.recordCompletedMatch).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['disconnect', 1],
      ['quit', 2],
    ])('does not count a %s', async (_label, dnf) => {
      matchPlayerDataRepo.claimSettle.mockResolvedValueOnce({
        _id: PLAYER_ROW_ID,
        settled: true,
        roomType: 0,
        dnfReason: dnf,
      });

      await service.savePlayerMatchData(USER_ID, {
        match_id: MATCH_ID,
        dnf_reason: dnf,
      });

      expect(userService.recordCompletedMatch).not.toHaveBeenCalled();
    });

    it('does not count an already settled replay', async () => {
      matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValueOnce(
        null,
      );
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        _id: PLAYER_ROW_ID,
        settled: true,
      });

      await service.savePlayerMatchData(USER_ID, { match_id: MATCH_ID });

      expect(userService.recordCompletedMatch).not.toHaveBeenCalled();
    });

    it('still settles when the counter write fails', async () => {
      userService.recordCompletedMatch.mockRejectedValueOnce(
        new Error('mongo down'),
      );

      const res = await service.savePlayerMatchData(USER_ID, {
        match_id: MATCH_ID,
        dnf_reason: 0,
      });

      expect(res).toMatchObject({ message: 'Match settled successfully' });
    });
  });

  it('throws when pre-match level snapshot is unavailable', async () => {
    userService.getScoreboardLevelSnapshot.mockRejectedValueOnce(
      new NotFoundException('User do not found!'),
    );

    await expect(
      service.savePlayerMatchData(USER_ID, { match_id: MATCH_ID }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  describe('getMatchScoreboard', () => {
    it('sorts by DP then peak speed, status only for caller matched by playerId', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'Winner',
            playerId: RIVAL_PLAYER_ID,
            drift_score: 4588,
            peak_drift_speed: 120,
            longest_drift_time: 9.5,
            equipped_avatar: 2,
            equipped_avatarFrame: 1,
          },
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 1856,
            peak_drift_speed: 84,
            longest_drift_time: 5.2,
            equipped_avatar: 4,
            equipped_avatarFrame: 3,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'Eliminate' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const res = await service.getMatchScoreboard(USER_ID, MATCH_ID);

      expect(res.data).toEqual([
        {
          position: 1,
          playerId: RIVAL_PLAYER_ID,
          first_name: 'Winner',
          equipped_avatar: 2,
          equipped_avatarFrame: 1,
          longest_drift_time: 9.5,
          peak_drift_speed: 120,
          drift_score: 4588,
          status: '',
          deleted: false,
        },
        {
          position: 2,
          playerId: CALLER_PLAYER_ID,
          first_name: 'RealCallerName',
          equipped_avatar: 4,
          equipped_avatarFrame: 3,
          longest_drift_time: 5.2,
          peak_drift_speed: 84,
          drift_score: 1856,
          status: 'ELIMINATED',
          deleted: false,
        },
      ]);
    });

    it('an anonymised row carries deleted: true (Legal Rule 3)', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'Deleted Captain',
            playerId: '',
            drift_score: 900,
            deleted: true,
          },
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 100,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'Eliminate' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const res = await service.getMatchScoreboard(USER_ID, MATCH_ID);

      expect(
        res.data.map((r) => [r.first_name, r.playerId, r.deleted]),
      ).toEqual([
        ['Deleted Captain', '', true],
        ['RealCallerName', CALLER_PLAYER_ID, false],
      ]);
    });

    it('DriftDual caller status is WIN or LOSS only', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 100,
            peak_drift_speed: 100,
            longest_drift_time: 10,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'DriftDual' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const win = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(win.data[0].status).toBe('WIN');
      expect(win.data[0].playerId).toBe(CALLER_PLAYER_ID);
      expect(win.data[0].first_name).toBe('RealCallerName');

      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 50,
            peak_drift_speed: 90,
            longest_drift_time: 4,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'DriftDual' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 2,
      });

      const lose = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(lose.data[0].status).toBe('LOSS');
    });

    it('localizes DriftDual status for Arabic caller lang', async () => {
      gameSettService.getUserLang.mockResolvedValueOnce(Language.ARABIC);
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 100,
            peak_drift_speed: 100,
            longest_drift_time: 10,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'DriftDual' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const win = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(win.data[0].status).toBe('فوز');
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.MATCH_WIN',
        Language.ARABIC,
      );
    });

    it('Eliminate dnf>0 is LOSS; finished place>1 is ELIMINATED', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 50,
            peak_drift_speed: 90,
            longest_drift_time: 4,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'Eliminate' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 2,
      });

      const quit = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(quit.data[0].status).toBe('LOSS');
    });

    it('never attaches status to AI rows even if names collide', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'RealCallerName',
            playerId: 'AI',
            drift_score: 9000,
            peak_drift_speed: 200,
            longest_drift_time: 12,
            equipped_avatar: 0,
            equipped_avatarFrame: 0,
          },
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 100,
            peak_drift_speed: 80,
            longest_drift_time: 4,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'Eliminate' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const res = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(res.data[0]).toMatchObject({
        playerId: 'AI',
        status: '',
      });
      expect(res.data[1]).toMatchObject({
        playerId: CALLER_PLAYER_ID,
        status: 'ELIMINATED',
      });
    });

    it('query playerId highlights that subject even when viewer is someone else', async () => {
      const SUBJECT_MONGO = '507f1f77bcf86cd799439099';
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'Winner',
            playerId: RIVAL_PLAYER_ID,
            drift_score: 4588,
            peak_drift_speed: 120,
            longest_drift_time: 9.5,
            equipped_avatar: 2,
            equipped_avatarFrame: 1,
          },
          {
            player_name: 'RealCallerName',
            playerId: CALLER_PLAYER_ID,
            drift_score: 1856,
            peak_drift_speed: 84,
            longest_drift_time: 5.2,
            equipped_avatar: 4,
            equipped_avatarFrame: 3,
          },
        ],
      });
      userService.existsByPlayerId.mockResolvedValueOnce({
        _id: SUBJECT_MONGO,
      });
      gameModeService.findById.mockResolvedValueOnce({
        data: { identity: 'Eliminate' },
      });
      matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce({
        dnfReason: 0,
      });

      const res = await service.getMatchScoreboard(
        USER_ID,
        MATCH_ID,
        RIVAL_PLAYER_ID,
      );

      expect(userService.existsByPlayerId).toHaveBeenCalledWith(RIVAL_PLAYER_ID);
      expect(matchPlayerDataRepo.findLatestByUserAndMatch).toHaveBeenCalledWith(
        SUBJECT_MONGO,
        MATCH_ID,
        { dnfReason: 1 },
      );
      expect(res.data[0]).toMatchObject({
        playerId: RIVAL_PLAYER_ID,
        status: 'WIN',
      });
      expect(res.data[1]).toMatchObject({
        playerId: CALLER_PLAYER_ID,
        status: '',
      });
    });

    it('throws when query playerId does not exist', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [
          {
            player_name: 'You',
            playerId: CALLER_PLAYER_ID,
            drift_score: 100,
            peak_drift_speed: 80,
            longest_drift_time: 4,
            equipped_avatar: 1,
            equipped_avatarFrame: 1,
          },
        ],
      });
      userService.existsByPlayerId.mockResolvedValueOnce(null);

      await expect(
        service.getMatchScoreboard(USER_ID, MATCH_ID, '9999999999'),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('returns empty array when match has no stored scoreboard', async () => {
      matchHistoryService.findById.mockResolvedValueOnce({
        _id: MATCH_ID,
        gameMode: GAME_MODE_ID,
        scoreboard: [],
      });

      const res = await service.getMatchScoreboard(USER_ID, MATCH_ID);
      expect(res.data).toEqual([]);
    });
  });

  describe('ensureJoinPlayerRow', () => {
    const joinStub = {
      match_id: MATCH_ID,
      room_type: 0 as const,
      isPrivateRoom: false,
      position: 0,
      stayTop2: false,
      photoSnaps: false,
      microChlWon: [],
      finish_time_ms: 0,
      dnf_reason: 0,
      xp: 0,
      coins: 0,
      drift_score: 0,
      top_speed: 0,
    };

    it('FreeToPlay: always inserts a new row (same matchId rejoin allowed)', async () => {
      matchPlayerDataRepo.create.mockResolvedValueOnce({
        _id: PLAYER_ROW_ID,
      });

      const res = await service.ensureJoinPlayerRow(
        USER_ID,
        joinStub,
        'FreeToPlay',
      );

      expect(res).toEqual({
        created: true,
        playerDataId: PLAYER_ROW_ID,
      });
      expect(matchPlayerDataRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: USER_ID,
          matchId: MATCH_ID,
          settled: false,
          multiAttempt: true,
        }),
      );
      expect(matchPlayerDataRepo.upsertByUserAndMatch).not.toHaveBeenCalled();
      expect(redisService.del).toHaveBeenCalledWith(
        `matchPlayersData:match:${MATCH_ID}`,
      );
    });

    it('DriftDual: upserts and reports created when insert wins', async () => {
      matchPlayerDataRepo.upsertByUserAndMatch.mockResolvedValueOnce({
        doc: { _id: PLAYER_ROW_ID, settled: false },
        created: true,
      });

      const res = await service.ensureJoinPlayerRow(
        USER_ID,
        joinStub,
        'DriftDual',
      );

      expect(res).toEqual({
        created: true,
        playerDataId: PLAYER_ROW_ID,
      });
      expect(matchPlayerDataRepo.upsertByUserAndMatch).toHaveBeenCalledWith(
        USER_ID,
        MATCH_ID,
        expect.objectContaining({
          userId: USER_ID,
          matchId: MATCH_ID,
          settled: false,
          multiAttempt: false,
        }),
      );
      expect(matchPlayerDataRepo.create).not.toHaveBeenCalled();
      expect(redisService.del).toHaveBeenCalledWith(
        `matchPlayersData:match:${MATCH_ID}`,
      );
    });

    it('DriftDual: reuses unsettled row from upsert match', async () => {
      matchPlayerDataRepo.upsertByUserAndMatch.mockResolvedValueOnce({
        doc: { _id: PLAYER_ROW_ID, settled: false },
        created: false,
      });

      const res = await service.ensureJoinPlayerRow(
        USER_ID,
        joinStub,
        'DriftDual',
      );

      expect(res).toEqual({
        created: false,
        reused: true,
        playerDataId: PLAYER_ROW_ID,
      });
      expect(redisService.del).not.toHaveBeenCalled();
    });

    it('DriftDual: does not open a second row after settle', async () => {
      matchPlayerDataRepo.upsertByUserAndMatch.mockResolvedValueOnce({
        doc: { _id: PLAYER_ROW_ID, settled: true },
        created: false,
      });

      const res = await service.ensureJoinPlayerRow(
        USER_ID,
        joinStub,
        'DriftDual',
      );

      expect(res).toEqual({
        created: false,
        reused: false,
        playerDataId: PLAYER_ROW_ID,
      });
    });
  });

  describe('getUserMatchStats', () => {
    it('counts a win only when position is 1 and the match was completed (ranked rows, M09 calculator)', async () => {
      matchPlayerDataRepo.findProfileRows.mockResolvedValueOnce([
        { position: 1, dnfReason: 0 },
        { position: 1, dnfReason: 2 },
        { position: 2, dnfReason: 0 },
      ]);

      const res = await service.getUserMatchStats(
        USER_ID,
        UserStateGameMode.DRIFT_DUAL,
      );

      expect(matchPlayerDataRepo.findProfileRows).toHaveBeenCalledWith(
        USER_ID,
        GAME_MODE_ID,
        { rooms: 'matchmaking' },
      );
      expect(res.totalMatches).toBe(3);
      expect(res.totalWins).toBe(1);
      expect(res.winRate).toBe(33.33);
    });
  });
});
