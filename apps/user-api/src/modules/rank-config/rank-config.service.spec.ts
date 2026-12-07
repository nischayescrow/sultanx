import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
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
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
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

  it('onModuleInit caches the active config', async () => {
    const active = { version: 1, status: RankConfigStatus.ACTIVE };
    mockRepo.findActive.mockResolvedValueOnce(active);

    await service.onModuleInit();

    expect(mockRedis.set).toHaveBeenCalledWith('rankConfig:active', active);
  });

  it('onModuleInit exits when no active rank config exists', async () => {
    mockRepo.findActive.mockResolvedValueOnce(null);
    const exit = jest.spyOn(process, 'exit').mockImplementation(((code: number) => {
      throw new Error(`exit:${code}`);
    }) as never);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);

    await expect(service.onModuleInit()).rejects.toThrow('exit:1');
    expect(console.log).toHaveBeenCalledWith('No active rank config');
    expect(exit).toHaveBeenCalledWith(1);
    expect(mockRedis.set).not.toHaveBeenCalled();

    exit.mockRestore();
    jest.spyOn(console, 'log').mockRestore();
  });

  it('getActive returns Redis cache', async () => {
    const cached = { version: 1, status: RankConfigStatus.ACTIVE };
    mockRedis.get.mockResolvedValueOnce(JSON.stringify(cached));

    const result = await service.getActive();
    expect(result).toEqual(cached);
    expect(mockRepo.findActive).not.toHaveBeenCalled();
  });

  it('getActive reads Mongo and caches when Redis is empty', async () => {
    const active = { version: 2, status: RankConfigStatus.ACTIVE, ladder: [] };
    mockRepo.findActive.mockResolvedValueOnce(active);

    const result = await service.getActive();

    expect(result).toEqual(active);
    expect(mockRedis.set).toHaveBeenCalledWith('rankConfig:active', active);
  });

  it('getActive throws when no active rank config exists', async () => {
    mockRepo.findActive.mockResolvedValue(null);

    await expect(service.getActive()).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
    await expect(service.getActive()).rejects.toThrow('No active rank config');
    expect(mockRedis.set).not.toHaveBeenCalled();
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
