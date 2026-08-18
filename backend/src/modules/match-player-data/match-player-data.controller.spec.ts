import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { MatchPlayerDataController } from './match-player-data.controller';
import { MatchPlayerDataService } from './match-player-data.service';
import {
  FindByUserGameMode,
  FindByUserRoomType,
  UserStateGameMode,
  UserStateSeasons,
} from './schemas/match-players-data.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const MATCH_ID = '507f1f77bcf86cd799439012';

describe('MatchPlayerDataController', () => {
  let controller: MatchPlayerDataController;

  const service = {
    findByUserId: jest.fn().mockResolvedValue({ data: [] }),
    addPlayerMatchData: jest.fn().mockResolvedValue({
      status: true,
      already_settled: false,
      match_player_data_id: '507f1f77bcf86cd799439013',
    }),
    generateScoreBoard: jest.fn().mockResolvedValue({
      xp: 10,
      coins: 5,
      level: 1,
    }),
    getUserMatchStats: jest.fn().mockResolvedValue({
      totalMatches: 0,
      totalWins: 0,
      winRate: 0,
      maxGraphHeight: 10,
      placeDistribution: {},
    }),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MatchPlayerDataController],
      providers: [{ provide: MatchPlayerDataService, useValue: service }],
    }).compile();

    controller = module.get<MatchPlayerDataController>(MatchPlayerDataController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('GET /match-player-data/user forwards query params', async () => {
    const query = {
      room_type: FindByUserRoomType.ONLINE,
      game_mode: FindByUserGameMode.DRIFT_DUAL,
      playerId: '1000000001',
    };

    await controller.findByUserId(req, query);

    expect(service.findByUserId).toHaveBeenCalledWith(
      USER_ID,
      query.room_type,
      query.game_mode,
      query.playerId,
    );
  });

  it('GET /match-player-data/user rejects missing auth user', () => {
    expect(() =>
      controller.findByUserId({} as FastifyRequest, {
        room_type: FindByUserRoomType.ONLINE,
        game_mode: FindByUserGameMode.DRIFT_DUAL,
      }),
    ).toThrow(UnauthorizedException);
  });

  it('PATCH /match-player-data/update forwards settle payload', async () => {
    const dto = {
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
    };

    const res = await controller.savePlayerMatchData(dto, req);

    expect(service.addPlayerMatchData).toHaveBeenCalledWith(USER_ID, dto);
    expect(res.status).toBe(true);
  });

  it('PATCH /match-player-data/update rejects missing auth user', () => {
    expect(() =>
      controller.savePlayerMatchData({ match_id: MATCH_ID }, {} as FastifyRequest),
    ).toThrow(UnauthorizedException);
  });

  it('POST /match-player-data/generate-scoreboard forwards dto', async () => {
    const dto = {
      match_id: MATCH_ID,
      drift_score: 100,
      longest_drift_sec: 5,
      peak_speed: 180,
      win_streak: 0,
      is_first_match_of_day: false,
    };

    await controller.generateScoreBoard(dto, req);

    expect(service.generateScoreBoard).toHaveBeenCalledWith(USER_ID, dto);
  });

  it('GET /match-player-data/user-stats forwards query params', async () => {
    const query = {
      game_mode: UserStateGameMode.DRIFT_DUAL,
      season: UserStateSeasons.ALL,
      playerId: '1000000001',
    };

    await controller.getUserMatchStats(req, query);

    expect(service.getUserMatchStats).toHaveBeenCalledWith(
      USER_ID,
      query.game_mode,
      query.season,
      query.playerId,
    );
  });
});
