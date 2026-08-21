import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { RankConfigService } from './rank-config.service';
import { RankConfigRepository } from './repository/rank-config.repository';
import { RedisService } from '../redis/redis.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankConfigStatus } from './schemas/rank-config.schema';

describe('RankConfigService', () => {
  let service: RankConfigService;

  const mockRepo = {
    findActive: jest.fn(),
    findAllActive: jest.fn(),
    create: jest.fn(),
    findById: jest.fn(),
    findAll: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    delPattern: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankConfigService,
        { provide: RankConfigRepository, useValue: mockRepo },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    service = module.get(RankConfigService);
  });

  it('ensureActiveConfig creates default when missing', async () => {
    mockRepo.findActive.mockResolvedValueOnce(null);
    mockRepo.create.mockResolvedValueOnce({
      toObject: () => ({
        version: 1,
        status: RankConfigStatus.ACTIVE,
        ladder: [{ rank: PlayerRankNo.SALIK, xpPerSubTier: 300 }],
      }),
    });

    const result = await service.ensureActiveConfig();
    expect(mockRepo.create).toHaveBeenCalled();
    expect(result.status).toBe(RankConfigStatus.ACTIVE);
    expect(mockRedis.set).toHaveBeenCalledWith(
      'rankConfig:active',
      expect.objectContaining({ status: RankConfigStatus.ACTIVE }),
    );
  });

  it('invalidateCaches drops active and list keys', async () => {
    await service.invalidateCaches('cfg1');
    expect(mockRedis.del).toHaveBeenCalledWith('rankConfig:active');
    expect(mockRedis.delPattern).toHaveBeenCalledWith('rankConfig:all:*');
    expect(mockRedis.del).toHaveBeenCalledWith('rankConfig:cfg1');
  });

  it('getActive returns Redis cache', async () => {
    const cached = { version: 1, status: RankConfigStatus.ACTIVE };
    mockRedis.get.mockResolvedValueOnce(JSON.stringify(cached));

    const result = await service.getActive();
    expect(result).toEqual(cached);
    expect(mockRepo.findActive).not.toHaveBeenCalled();
  });

  it('getXpPerSubTier reads ladder from active config', async () => {
    mockRedis.get.mockResolvedValueOnce(
      JSON.stringify({
        ladder: [
          { rank: PlayerRankNo.SALIK, xpPerSubTier: 300 },
          { rank: PlayerRankNo.SAQR, xpPerSubTier: 200 },
        ],
      }),
    );

    await expect(service.getXpPerSubTier(PlayerRankNo.SAQR)).resolves.toBe(
      200,
    );
  });

  it('getXpPerSubTier throws when rank missing', async () => {
    mockRedis.get.mockResolvedValueOnce(JSON.stringify({ ladder: [] }));
    await expect(service.getXpPerSubTier(99)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
