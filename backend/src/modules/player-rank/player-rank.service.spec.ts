import { Test, TestingModule } from '@nestjs/testing';
import { PlayerRankService } from './player-rank.service';
import { PlayerRankRepository } from './repository/player-rank.repository';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('PlayerRankService', () => {
  let service: PlayerRankService;

  const mockCatalogRepo = {
    findById: jest.fn(),
    findByRankNo: jest.fn(),
    findAll: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    delLangKeys: jest.fn().mockResolvedValue(undefined),
  };

  const mockLocal = {
    translate: jest.fn((text) => text?.en ?? ''),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerRankService,
        { provide: PlayerRankRepository, useValue: mockCatalogRepo },
        { provide: RedisService, useValue: mockRedis },
        { provide: LocalizationService, useValue: mockLocal },
      ],
    }).compile();

    service = module.get(PlayerRankService);
  });

  it('findCatalogByRank returns repo row without localization', async () => {
    const row = {
      rank: PlayerRankNo.SAQR,
      rewardId: 'r1',
      displayName: { en: 'Saqr', ar: 'صقر' },
    };
    mockCatalogRepo.findByRankNo.mockResolvedValueOnce(row);

    const result = await service.findCatalogByRank(PlayerRankNo.SAQR, {
      rewardId: 1,
      rank: 1,
    });
    expect(result).toEqual(row);
    expect(mockCatalogRepo.findByRankNo).toHaveBeenCalledWith(
      PlayerRankNo.SAQR,
      { rewardId: 1, rank: 1 },
    );
    expect(mockLocal.translate).not.toHaveBeenCalled();
  });

  it('findByRank localizes displayName and caches', async () => {
    mockCatalogRepo.findByRankNo.mockResolvedValueOnce({
      rank: PlayerRankNo.SALIK,
      displayName: { en: 'Salik', ar: 'سالك' },
      rewardId: 'r1',
    });
    mockLocal.translate.mockReturnValueOnce('Salik');

    const result = await service.findByRank(
      PlayerRankNo.SALIK,
      Language.ENGLISH,
    );
    expect(result.displayName).toBe('Salik');
    expect(mockRedis.set).toHaveBeenCalledWith(
      `playerRank:${PlayerRankNo.SALIK}:lang:${Language.ENGLISH}`,
      expect.objectContaining({ displayName: 'Salik' }),
    );
  });

  it('findByRank returns Redis cache when present', async () => {
    const cached = { rank: PlayerRankNo.SALIK, displayName: 'Salik' };
    mockRedis.get.mockResolvedValueOnce(JSON.stringify(cached));

    const result = await service.findByRank(
      PlayerRankNo.SALIK,
      Language.ENGLISH,
    );
    expect(result).toEqual(cached);
    expect(mockCatalogRepo.findByRankNo).not.toHaveBeenCalled();
  });

  it('invalidateRankCache drops en/ar catalog keys', async () => {
    await service.invalidateRankCache(PlayerRankNo.SALIK);
    expect(mockRedis.delLangKeys).toHaveBeenCalledWith(
      `playerRank:${PlayerRankNo.SALIK}`,
    );
  });
});
