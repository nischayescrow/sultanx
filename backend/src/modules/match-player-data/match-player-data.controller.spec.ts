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
    savePlayerMatchData: jest.fn().mockResolvedValue({
      message: 'Match settled successfully',
      scoreBoard: { total_xp: 10, level: 1 },
    }),
    validatePlayersBoardData: jest.fn().mockResolvedValue({
      players: [{ player_name: 'You', drift_score: 100, peak_drift_speed: 80, longest_drift_time: 5 }],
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

  it('POST /match-player-data/score-board forwards auth user + dto', async () => {
    const dto = {
      match_id: MATCH_ID,
      players: [
        {
          player_name: 'You',
          drift_score: 1856,
          peak_drift_speed: 84,
          longest_drift_time: 5.2,
        },
      ],
    };

    const res = await controller.validatePlayersBoardData(dto, req);

    expect(service.validatePlayersBoardData).toHaveBeenCalledWith(USER_ID, dto);
    expect(res.players).toHaveLength(1);
  });

  it('POST /match-player-data/score-board rejects missing auth user', () => {
    expect(() =>
      controller.validatePlayersBoardData(
        { match_id: MATCH_ID, players: [] },
        {} as FastifyRequest,
      ),
    ).toThrow(UnauthorizedException);
  });
});
