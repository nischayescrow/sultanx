import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MatchHistoryService } from './match-history.service';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { MatchStatus } from './schemas/match-history.schema';

describe('MatchHistoryService', () => {
  let service: MatchHistoryService;

  const matchHistoryRepo = {
    update: jest.fn(),
  };

  const matchPlayerDataService = {
    wasUserInMatch: jest.fn(),
  };

  const redisService = {
    del: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MatchHistoryService,
        { provide: MatchHistoryRepository, useValue: matchHistoryRepo },
        { provide: GamemodeService, useValue: {} },
        {
          provide: MatchPlayerDataService,
          useValue: matchPlayerDataService,
        },
        { provide: UserService, useValue: {} },
        { provide: RedisService, useValue: redisService },
      ],
    }).compile();

    service = module.get(MatchHistoryService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('updateById', () => {
    const userId = '507f1f77bcf86cd799439011';
    const matchId = '507f1f77bcf86cd799439012';

    it('rejects update when caller has no match-player-data row', async () => {
      matchPlayerDataService.wasUserInMatch.mockResolvedValueOnce(false);

      await expect(
        service.updateById(userId, matchId, {
          status: MatchStatus.COMPLETED,
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      expect(matchHistoryRepo.update).not.toHaveBeenCalled();
    });

    it('updates when caller played in the match', async () => {
      matchPlayerDataService.wasUserInMatch.mockResolvedValueOnce(true);
      matchHistoryRepo.update.mockResolvedValueOnce({
        _id: matchId,
        roomId: 'room-1',
      });

      const result = await service.updateById(userId, matchId, {
        status: MatchStatus.COMPLETED,
      });

      expect(result.status).toBe(true);
      expect(matchHistoryRepo.update).toHaveBeenCalledWith(
        matchId,
        expect.objectContaining({ status: MatchStatus.COMPLETED }),
      );
      expect(redisService.del).toHaveBeenCalled();
    });

    it('throws NotFound when match row missing after membership check', async () => {
      matchPlayerDataService.wasUserInMatch.mockResolvedValueOnce(true);
      matchHistoryRepo.update.mockResolvedValueOnce(null);

      await expect(
        service.updateById(userId, matchId, {
          status: MatchStatus.COMPLETED,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });
});
