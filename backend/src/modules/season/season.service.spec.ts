import { BadRequestException, NotFoundException } from '@nestjs/common';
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
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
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

  it('should be defined', () => {
    expect(service).toBeDefined();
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

  describe('create', () => {
    it('rejects endDate before startDate', async () => {
      await expect(
        service.create({
          seasonId: 1,
          name: { en: 'S1' },
          startDate: new Date('2026-03-01'),
          endDate: new Date('2026-01-01'),
        } as any),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects duplicate seasonId', async () => {
      mockRepo.findBySeasonId.mockResolvedValueOnce({ _id: 'x' });
      await expect(
        service.create({
          seasonId: 1,
          name: { en: 'S1' },
          startDate: new Date('2026-01-01'),
          endDate: new Date('2026-03-01'),
        } as any),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('creates and invalidates list caches', async () => {
      mockRepo.findBySeasonId.mockResolvedValueOnce(null);
      const created = { _id: '1', seasonId: 1 };
      mockRepo.create.mockResolvedValueOnce(created);

      const result = await service.create({
        seasonId: 1,
        name: { en: 'S1' },
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-03-01'),
      } as any);

      expect(result).toEqual(created);
      expect(mockRedis.del).toHaveBeenCalledWith('season:list:active');
      expect(mockRedis.delPattern).toHaveBeenCalledWith('season:list:all:*');
    });
  });

  describe('deleteById', () => {
    it('deletes and invalidates caches', async () => {
      mockRepo.delete.mockResolvedValueOnce({ _id: '1', seasonId: 5 });
      await service.deleteById('1');
      expect(mockRedis.del).toHaveBeenCalledWith('season:1');
      expect(mockRedis.del).toHaveBeenCalledWith('season:seasonId:5');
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
});
