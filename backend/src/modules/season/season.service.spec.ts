import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { SeasonService } from './season.service';
import { SeasonRepository } from './repositories/season.repository';
import { RedisService } from '../redis/redis.service';

describe('SeasonService', () => {
  let service: SeasonService;

  const mockRepo = {
    findById: jest.fn(),
    findBySeasonId: jest.fn(),
    requireBySeasonId: jest.fn(),
    findActive: jest.fn(),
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
        SeasonService,
        { provide: SeasonRepository, useValue: mockRepo },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    service = module.get(SeasonService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('onModuleInit', () => {
    it('warms the active-season cache when one season is active', async () => {
      const active = {
        _id: '1',
        seasonId: 1,
        isActive: true,
        endDate: new Date('2099-12-31T23:59:59.000Z'),
        timezone: 'Asia/Riyadh',
      };
      mockRepo.findActive.mockResolvedValueOnce([active]);
      const exitSpy = jest
        .spyOn(process, 'exit')
        .mockImplementation((() => undefined) as typeof process.exit);

      await service.onModuleInit();

      expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', [
        active,
      ]);
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it('stops the process when no season is active', async () => {
      mockRepo.findActive.mockResolvedValueOnce([]);
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`exit ${code}`);
      }) as typeof process.exit);
      const logSpy = jest
        .spyOn(console, 'log')
        .mockImplementation(() => undefined);

      await expect(service.onModuleInit()).rejects.toThrow('exit 1');

      expect(logSpy).toHaveBeenCalledWith('no active season found!!');
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(mockRedis.set).not.toHaveBeenCalled();
    });

    it('stops the process when the season read fails', async () => {
      mockRepo.findActive.mockRejectedValueOnce(new Error('db down'));
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`exit ${code}`);
      }) as typeof process.exit);

      await expect(service.onModuleInit()).rejects.toThrow('exit 1');
      expect(exitSpy).toHaveBeenCalledWith(1);
    });

    it('starts when the active season ends today', async () => {
      const active = {
        _id: '1',
        seasonId: 1,
        isActive: true,
        endDate: new Date(),
        timezone: 'Asia/Riyadh',
      };
      mockRepo.findActive.mockResolvedValueOnce([active]);
      const exitSpy = jest
        .spyOn(process, 'exit')
        .mockImplementation((() => undefined) as typeof process.exit);

      await service.onModuleInit();

      expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', [
        active,
      ]);
      expect(exitSpy).not.toHaveBeenCalled();
    });

    it('stops the process when the active season end date is before today', async () => {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      mockRepo.findActive.mockResolvedValueOnce([
        {
          _id: '1',
          seasonId: 1,
          isActive: true,
          endDate: yesterday,
          timezone: 'Asia/Riyadh',
        },
      ]);
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`exit ${code}`);
      }) as typeof process.exit);
      const logSpy = jest
        .spyOn(console, 'log')
        .mockImplementation(() => undefined);

      await expect(service.onModuleInit()).rejects.toThrow('exit 1');

      expect(logSpy).toHaveBeenCalledWith('season ended!!');
      expect(exitSpy).toHaveBeenCalledWith(1);
      expect(mockRedis.set).not.toHaveBeenCalled();
    });
  });

  describe('findById', () => {
    it('returns cached data when present', async () => {
      const cached = { _id: '1', seasonId: 1 };
      mockRedis.get.mockResolvedValueOnce(JSON.stringify(cached));

      const result = await service.findById('1');
      expect(result.data).toEqual(cached);
      expect(mockRepo.findById).not.toHaveBeenCalled();
    });

    it('loads from repo and caches on miss', async () => {
      const doc = { _id: '1', seasonId: 1 };
      mockRepo.findById.mockResolvedValueOnce(doc);

      const result = await service.findById('1');
      expect(result.data).toEqual(doc);
      expect(mockRedis.set).toHaveBeenCalledWith('season:1', doc);
    });
  });

  describe('findBySeasonId', () => {
    it('throws when season missing (via repo)', async () => {
      mockRepo.requireBySeasonId.mockRejectedValueOnce(
        new NotFoundException('not found'),
      );
      await expect(service.findBySeasonId(99)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('requireActiveSeason', () => {
    it('returns first active season', async () => {
      const active = { _id: '1', seasonId: 1, isActive: true };
      mockRedis.get.mockResolvedValueOnce(JSON.stringify([active]));

      const result = await service.requireActiveSeason();
      expect(result).toEqual(active);
    });

    it('throws 500 when no active season', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify([]));

      const error = await service.requireActiveSeason().catch((caught) => caught);

      expect(error).toBeInstanceOf(InternalServerErrorException);
      expect(error.message).toBe('no active season found!!');
      expect(error.getStatus()).toBe(500);
    });
  });
});
