import { Test, TestingModule } from '@nestjs/testing';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardPeriod } from './schemas/leaderboard.schema';
import { UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';

describe('LeaderboardController', () => {
  let controller: LeaderboardController;

  const mockService = {
    getLeaderboard: jest.fn().mockResolvedValue({ season: {}, user: {}, data: [] }),
    seedLeaderboard: jest.fn().mockResolvedValue({ ok: true }),
    resetAllLeaderboards: jest.fn().mockResolvedValue({ ok: true }),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [LeaderboardController],
      providers: [{ provide: LeaderboardService, useValue: mockService }],
    }).compile();

    controller = module.get(LeaderboardController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('getLeaderboardTable requires auth user', () => {
    expect(() =>
      controller.getLeaderboardTable({} as FastifyRequest, {
        gameMode: '507f1f77bcf86cd799439011',
        period: LeaderboardPeriod.TODAY,
        global: true,
      }),
    ).toThrow(UnauthorizedException);
  });

  it('getLeaderboardTable forwards query', () => {
    const mode = '507f1f77bcf86cd799439011';
    controller.getLeaderboardTable({ user: 'u1' } as FastifyRequest, {
      gameMode: mode,
      period: LeaderboardPeriod.WEEKLY,
      global: false,
    });

    expect(mockService.getLeaderboard).toHaveBeenCalledWith(
      mode,
      LeaderboardPeriod.WEEKLY,
      'u1',
      false,
    );
  });
});
