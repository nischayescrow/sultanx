import {
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MatchPlayerDataService } from './match-player-data.service';
import { MatchPlayerDataRepository } from './repositories/match-player-data.repository';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { MatchHistoryService } from '../match-history/match-history.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { ScoreConfigService } from '../score-config/score-config.service';
import { ScoreCalculatorService } from '../score-config/score-calculator.service';

const USER_ID = '507f1f77bcf86cd799439011';
const MATCH_ID = '507f1f77bcf86cd799439012';
const PLAYER_ROW_ID = '507f1f77bcf86cd799439013';

describe('MatchPlayerDataService settlement flow (unit)', () => {
  let service: MatchPlayerDataService;

  const matchPlayerDataRepo = {
    findLatestUnsettledByUserAndMatch: jest.fn(),
    findLatestByUserAndMatch: jest.fn(),
    claimSettle: jest.fn(),
    findByMatchId: jest.fn().mockResolvedValue([]),
  };

  const matchHistoryService = {
    findById: jest.fn().mockResolvedValue({
      _id: MATCH_ID,
      gameMode: '507f1f77bcf86cd799439014',
    }),
  };

  const userService = {
    findLeanById: jest.fn().mockResolvedValue({
      _id: USER_ID,
      liveStatus: 0,
    }),
    applyMatchWalletInc: jest.fn().mockResolvedValue(undefined),
    setLiveStatus: jest.fn().mockResolvedValue(undefined),
  };

  const achmProgressService = {
    updateAchievement: jest.fn().mockResolvedValue({ userAchieved: [] }),
  };

  const leaderboardService = {
    updateUserLeaderBoards: jest.fn().mockResolvedValue(undefined),
  };

  const redisService = {
    get: jest.fn(),
    set: jest.fn(),
    del: jest.fn(),
    delPattern: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValue({
      _id: PLAYER_ROW_ID,
      settled: false,
    });
    matchPlayerDataRepo.claimSettle.mockResolvedValue({
      _id: PLAYER_ROW_ID,
      settled: true,
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchPlayerDataService,
        { provide: MatchPlayerDataRepository, useValue: matchPlayerDataRepo },
        { provide: GamemodeService, useValue: {} },
        { provide: UserService, useValue: userService },
        { provide: MatchHistoryService, useValue: matchHistoryService },
        { provide: RecentPlayerService, useValue: {} },
        { provide: LeaderboardService, useValue: leaderboardService },
        { provide: AchievementProgressService, useValue: achmProgressService },
        { provide: PlayerRankService, useValue: {} },
        { provide: GameSettingService, useValue: {} },
        { provide: LocalizationService, useValue: {} },
        { provide: RedisService, useValue: redisService },
        { provide: ScoreConfigService, useValue: {} },
        { provide: ScoreCalculatorService, useValue: {} },
      ],
    }).compile();

    service = module.get<MatchPlayerDataService>(MatchPlayerDataService);
  });

  it('rejects settle when match_id is missing', async () => {
    await expect(service.addPlayerMatchData(USER_ID, {})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects settle when user is missing', async () => {
    userService.findLeanById.mockResolvedValueOnce(null);

    await expect(
      service.addPlayerMatchData(USER_ID, { match_id: MATCH_ID }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects settle when join stub is missing', async () => {
    matchPlayerDataRepo.findLatestUnsettledByUserAndMatch.mockResolvedValueOnce(
      null,
    );
    matchPlayerDataRepo.findLatestByUserAndMatch.mockResolvedValueOnce(null);

    await expect(
      service.addPlayerMatchData(USER_ID, { match_id: MATCH_ID }),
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

    const res = await service.addPlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
    });

    expect(res).toEqual({
      status: true,
      already_settled: true,
      match_player_data_id: PLAYER_ROW_ID,
    });
    expect(matchPlayerDataRepo.claimSettle).not.toHaveBeenCalled();
    expect(achmProgressService.updateAchievement).not.toHaveBeenCalled();
  });

  it('settles row and runs progression side-effects on first claim', async () => {
    const res = await service.addPlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      position: 1,
      finished: true,
      finish_time_ms: 12000,
      xp: 10,
      coins: 5,
      drift_score: 100,
      top_speed: 180,
      nitro_usage: 1,
      crashes: 0,
    });

    expect(matchPlayerDataRepo.claimSettle).toHaveBeenCalledWith(
      PLAYER_ROW_ID,
      expect.objectContaining({
        driftScore: 100,
        xp: 10,
        coins: 5,
      }),
    );
    expect(achmProgressService.updateAchievement).toHaveBeenCalled();
    expect(userService.applyMatchWalletInc).toHaveBeenCalled();
    expect(leaderboardService.updateUserLeaderBoards).toHaveBeenCalled();
    expect(res).toMatchObject({
      status: true,
      already_settled: false,
      match_player_data_id: PLAYER_ROW_ID,
    });
  });

  it('returns idempotent response when atomic claim loses race', async () => {
    matchPlayerDataRepo.claimSettle.mockResolvedValueOnce(null);

    const res = await service.addPlayerMatchData(USER_ID, {
      match_id: MATCH_ID,
      xp: 10,
      coins: 5,
      drift_score: 100,
    });

    expect(res).toEqual({
      status: true,
      already_settled: true,
      match_player_data_id: PLAYER_ROW_ID,
    });
    expect(achmProgressService.updateAchievement).not.toHaveBeenCalled();
  });
});
