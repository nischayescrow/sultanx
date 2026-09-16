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
    getMatchScoreboard: jest.fn().mockResolvedValue({
      data: [
        {
          position: 1,
          playerId: '1000000001',
          equipped_avatar: 2,
          equipped_avatarFrame: 1,
          first_name: 'Winner',
          longest_drift_time: 9.5,
          peak_drift_speed: 120,
          drift_score: 4588,
          status: 'WIN',
        },
      ],
    }),
    savePlayerMatchData: jest.fn().mockResolvedValue({
      message: 'Match settled successfully',
      scoreBoard: { total_xp: 10, level: 1 },
    }),
    validatePlayersBoardData: jest.fn().mockResolvedValue({
      players: [
        {
          player_name: 'You',
          playerId: '1000000001',
          drift_score: 100,
          peak_drift_speed: 80,
          longest_drift_time: 5,
        },
      ],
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

  it('GET /match-player-data/scoreboard forwards match_id', async () => {
    const query = { match_id: MATCH_ID };

    const res = await controller.getMatchScoreboard(req, query);

    expect(service.getMatchScoreboard).toHaveBeenCalledWith(
      USER_ID,
      MATCH_ID,
      undefined,
    );
    expect(res.data).toHaveLength(1);
    expect(res.data[0].status).toBe('WIN');
  });

  it('GET /match-player-data/scoreboard forwards optional playerId', async () => {
    const query = { match_id: MATCH_ID, playerId: '1000000002' };

    await controller.getMatchScoreboard(req, query);

    expect(service.getMatchScoreboard).toHaveBeenCalledWith(
      USER_ID,
      MATCH_ID,
      '1000000002',
    );
  });

  it('GET /match-player-data/scoreboard rejects missing auth user', () => {
    expect(() =>
      controller.getMatchScoreboard({} as FastifyRequest, {
        match_id: MATCH_ID,
      }),
    ).toThrow(UnauthorizedException);
  });

  it('PATCH /match-player-data/update forwards settle payload', async () => {
    const dto = {
      match_id: MATCH_ID,
      position: 1,
      finish_time: 12000,
      xp: 10,
      coins: 5,
      drift_score: 100,
      peak_drift_speed: 180,
    };

    const res = await controller.savePlayerMatchData(dto, req);

    expect(service.savePlayerMatchData).toHaveBeenCalledWith(USER_ID, dto);
    expect(res.message).toContain('settled');
  });

  it('PATCH /match-player-data/update rejects missing auth user', () => {
    expect(() =>
      controller.savePlayerMatchData({ match_id: MATCH_ID }, {} as FastifyRequest),
    ).toThrow(UnauthorizedException);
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
