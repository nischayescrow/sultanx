import { Test, TestingModule } from '@nestjs/testing';
import { LeaderboardController } from './leaderboard.controller';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardPeriod } from './schemas/leaderboard.schema';
import { UnauthorizedException } from '@nestjs/common';
import type { FastifyRequest } from 'fastify';
import { UserService } from '../user/user.service';
import { AdminGuard } from '@/common/guards/admin.guard';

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
      providers: [{ provide: LeaderboardService, useValue: mockService }, { provide: UserService, useValue: { isAdmin: jest.fn() } }],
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

  it.each([
    [LeaderboardPeriod.TODAY, true],
    [LeaderboardPeriod.WEEKLY, true],
    [LeaderboardPeriod.SEASON, true],
    [LeaderboardPeriod.TODAY, false],
    [LeaderboardPeriod.WEEKLY, false],
    [LeaderboardPeriod.SEASON, false],
  ])(
    'getLeaderboardTable forwards period=%s global=%s',
    (period, global) => {
      const mode = '507f1f77bcf86cd799439011';
      controller.getLeaderboardTable({ user: 'u1' } as FastifyRequest, {
        gameMode: mode,
        period,
        global,
      });

      expect(mockService.getLeaderboard).toHaveBeenCalledWith(
        mode,
        period,
        'u1',
        global,
      );
    },
  );

  it('seed and reset routes are admin-only', () => {
    for (const handler of [
      LeaderboardController.prototype.seedLeaderBoard,
      LeaderboardController.prototype.resetLeaderBoard,
    ]) {
      const guards = Reflect.getMetadata('__guards__', handler) as unknown[];
      expect(guards).toContain(AdminGuard);
    }
  });
});
