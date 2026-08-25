import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { PlayerRankStateController } from './player-rank-state.controller';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankNo } from '../user/schemas/user.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const VIEW = {
  seasonId: 1,
  rank: PlayerRankNo.SALIK,
  rankXp: 10,
  xpPerSubTier: 300,
};

describe('PlayerRankStateController', () => {
  let controller: PlayerRankStateController;

  const service = {
    getMyClientView: jest.fn().mockResolvedValue(VIEW),
    getClientViewByPlayerId: jest.fn().mockResolvedValue(VIEW),
    seedForAllUsers: jest.fn().mockResolvedValue({
      ok: true,
      totalUsers: 2,
      ensured: 2,
      seasonId: 1,
    }),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlayerRankStateController],
      providers: [{ provide: PlayerRankStateService, useValue: service }],
    }).compile();

    controller = module.get(PlayerRankStateController);
  });

  it('GET /player-rank-state/user requires auth', () => {
    expect(() => controller.getUser({} as FastifyRequest)).toThrow(
      UnauthorizedException,
    );
  });

  it('GET /player-rank-state/user uses playerId when provided', async () => {
    await controller.getUser(req, '1000000001');
    expect(service.getClientViewByPlayerId).toHaveBeenCalledWith('1000000001');
    expect(service.getMyClientView).not.toHaveBeenCalled();
  });

  it('GET /player-rank-state/user without playerId returns self', async () => {
    await controller.getUser(req);
    expect(service.getMyClientView).toHaveBeenCalledWith(USER_ID);
  });

  it('GET /player-rank-state/seed seeds all users', async () => {
    await controller.seed();
    expect(service.seedForAllUsers).toHaveBeenCalled();
  });
});
