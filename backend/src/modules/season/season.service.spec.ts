import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { SeasonService } from './season.service';
import { SeasonRepository } from './repositories/season.repository';
import { RedisService } from '../redis/redis.service';
import { TEMP_SEASON_ID } from './season.constants';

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
    deactivateAllExcept: jest.fn().mockResolvedValue(0),
    setActiveBySeasonId: jest.fn(),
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

    it('deactivates other seasons when creating as active', async () => {
      mockRepo.findBySeasonId.mockResolvedValueOnce(null);
      mockRepo.create.mockResolvedValueOnce({ _id: '2', seasonId: 2 });

      await service.create({
        seasonId: 2,
        name: { en: 'S2' },
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-03-01'),
        isActive: true,
      } as any);

      expect(mockRepo.deactivateAllExcept).toHaveBeenCalledWith(2);
    });
  });

  describe('updateById', () => {
    it('deactivates other seasons when setting isActive true', async () => {
      mockRepo.findById.mockResolvedValue({
        _id: '1',
        seasonId: 1,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-03-01'),
      });
      mockRepo.update.mockResolvedValueOnce({ _id: '1', seasonId: 1 });

      await service.updateById('1', { isActive: true });

      expect(mockRepo.deactivateAllExcept).toHaveBeenCalledWith(1);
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

  describe('ensureTempActiveSeason', () => {
    it('creates season 1 when missing and warms caches', async () => {
      mockRepo.findBySeasonId.mockResolvedValueOnce(null);
      const createdDoc = {
        toObject: () => ({
          _id: 'abc',
          seasonId: TEMP_SEASON_ID,
          isActive: true,
        }),
      };
      mockRepo.create.mockResolvedValueOnce(createdDoc);
      const active = {
        _id: 'abc',
        seasonId: TEMP_SEASON_ID,
        isActive: true,
      };
      mockRepo.requireBySeasonId.mockResolvedValueOnce(active);

      const result = await service.ensureTempActiveSeason();

      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          seasonId: TEMP_SEASON_ID,
          isActive: true,
          totalWeeks: 8,
        }),
      );
      expect(mockRepo.deactivateAllExcept).toHaveBeenCalledWith(TEMP_SEASON_ID);
      expect(mockRedis.set).toHaveBeenCalledWith(
        `season:seasonId:${TEMP_SEASON_ID}`,
        active,
      );
      expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', [active]);
      expect(result).toEqual(active);
    });

    it('reactivates season 1 if inactive', async () => {
      mockRepo.findBySeasonId.mockResolvedValueOnce({
        _id: 'abc',
        seasonId: TEMP_SEASON_ID,
        isActive: false,
      });
      mockRepo.setActiveBySeasonId.mockResolvedValueOnce({
        _id: 'abc',
        seasonId: TEMP_SEASON_ID,
        isActive: true,
      });
      const active = {
        _id: 'abc',
        seasonId: TEMP_SEASON_ID,
        isActive: true,
      };
      mockRepo.requireBySeasonId.mockResolvedValueOnce(active);

      await service.ensureTempActiveSeason();

      expect(mockRepo.create).not.toHaveBeenCalled();
      expect(mockRepo.setActiveBySeasonId).toHaveBeenCalledWith(
        TEMP_SEASON_ID,
        true,
      );
      expect(mockRepo.deactivateAllExcept).toHaveBeenCalledWith(TEMP_SEASON_ID);
    });
  });

  describe('requireActiveSeason', () => {
    it('returns first active season', async () => {
      const active = { _id: '1', seasonId: 1, isActive: true };
      mockRedis.get.mockResolvedValueOnce(JSON.stringify([active]));

      const result = await service.requireActiveSeason();
      expect(result).toEqual(active);
    });

    it('throws when no active season', async () => {
      mockRedis.get.mockResolvedValueOnce(JSON.stringify([]));
      await expect(service.requireActiveSeason()).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });
});
