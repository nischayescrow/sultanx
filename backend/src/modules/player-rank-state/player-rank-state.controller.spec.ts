import { UnauthorizedException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type { FastifyRequest } from 'fastify';
import { PlayerRankStateController } from './player-rank-state.controller';
import { PlayerRankStateService } from './player-rank-state.service';
import { SeasonRankResetService } from './season-rank-reset.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { UserService } from '../user/user.service';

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
    seedForAllUsers: jest.fn().mockResolvedValue({
      ok: true,
      totalUsers: 2,
      ensured: 2,
      seasonId: 1,
    }),
  };

  const reset = {
    getReveal: jest.fn().mockResolvedValue(null),
    ackReveal: jest.fn().mockResolvedValue({ shown: true }),
  };

  const req = { user: USER_ID } as unknown as FastifyRequest;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      controllers: [PlayerRankStateController],
      providers: [
        { provide: PlayerRankStateService, useValue: service },
        { provide: SeasonRankResetService, useValue: reset },
        { provide: UserService, useValue: { isAdmin: jest.fn() } },
      ],
    }).compile();

    controller = module.get(PlayerRankStateController);
  });

  it('GET /player-rank-state/user requires auth', () => {
    expect(() => controller.getUser({} as FastifyRequest)).toThrow(
      UnauthorizedException,
    );
  });

  it('GET /player-rank-state/user returns self ladder view', async () => {
    await controller.getUser(req);
    expect(service.getMyClientView).toHaveBeenCalledWith(USER_ID);
  });

  it('GET /player-rank-state/season-reveal wraps the PRG-04 view (null = nothing to show)', async () => {
    await expect(controller.getSeasonReveal(req)).resolves.toEqual({
      data: null,
    });
    expect(reset.getReveal).toHaveBeenCalledWith(USER_ID);
    await expect(
      controller.getSeasonReveal({} as FastifyRequest),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('POST /player-rank-state/season-reveal/ack marks it shown', async () => {
    await expect(controller.ackSeasonReveal(req)).resolves.toEqual({
      shown: true,
    });
    expect(reset.ackReveal).toHaveBeenCalledWith(USER_ID);
    expect(() => controller.ackSeasonReveal({} as FastifyRequest)).toThrow(
      UnauthorizedException,
    );
  });

  it('GET /player-rank-state/seed seeds all users', async () => {
    await controller.seed();
    expect(service.seedForAllUsers).toHaveBeenCalled();
  });
});
