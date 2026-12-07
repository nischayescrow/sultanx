import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { MatchHistoryService } from './match-history.service';
import { MatchHistoryRepository } from './repositories/match-history.repository';
import { GamemodeService } from '../gamemode/gamemode.service';
import { MatchPlayerDataService } from '../match-player-data/match-player-data.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { MatchStatus } from './schemas/match-history.schema';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('MatchHistoryService', () => {
  let service: MatchHistoryService;

  const matchHistoryRepo = {
    update: jest.fn(),
    findCaptainMatches: jest.fn(),
    anonymiseCaptain: jest.fn(),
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
        {
          provide: LocalizationService,
          useValue: {
            translateByI18: jest.fn(
              () => 'Match history updated successfully',
            ),
          },
        },
        {
          provide: GameSettingService,
          useValue: {
            getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
          },
        },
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

  describe('anonymiseCaptain (account purge, Legal Rule 3)', () => {
    it("rewrites the Captain's rows as 'Deleted Captain' and drops the cached payloads", async () => {
      matchHistoryRepo.findCaptainMatches.mockResolvedValue([
        { id: 'm1', roomId: 'r1' },
      ]);
      await expect(service.anonymiseCaptain(['u1', 'SX42'])).resolves.toBe(1);
      expect(matchHistoryRepo.anonymiseCaptain).toHaveBeenCalledWith(
        ['u1', 'SX42'],
        'Deleted Captain',
      );
      expect(redisService.del).toHaveBeenCalledWith('matchHistoryData:m1');
      expect(redisService.del).toHaveBeenCalledWith('matchHistoryData:room:r1');
    });

    it('drops the cache before the rewrite too, so a failed retry leaves no stale name', async () => {
      matchHistoryRepo.findCaptainMatches.mockResolvedValue([
        { id: 'm1', roomId: 'r1' },
      ]);
      redisService.del
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1)
        .mockRejectedValueOnce(new Error('redis down'));
      await expect(service.anonymiseCaptain(['u1'])).rejects.toThrow(
        'redis down',
      );
      expect(matchHistoryRepo.anonymiseCaptain).toHaveBeenCalled();
      expect(redisService.del).toHaveBeenCalledWith('matchHistoryData:m1');
    });

    it('a Captain with no matches touches nothing', async () => {
      matchHistoryRepo.findCaptainMatches.mockResolvedValue([]);
      await expect(service.anonymiseCaptain(['u1'])).resolves.toBe(0);
      expect(matchHistoryRepo.anonymiseCaptain).not.toHaveBeenCalled();
      expect(redisService.del).not.toHaveBeenCalled();
    });
  });
});
