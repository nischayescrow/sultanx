import { NotFoundException, ServiceUnavailableException } from '@nestjs/common';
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

    it('BF19 §75.9: starts with no active season and logs an error', async () => {
      mockRepo.findActive.mockResolvedValueOnce([]);
      const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
        code?: number,
      ) => {
        throw new Error(`exit ${code}`);
      }) as typeof process.exit);
      const errorSpy = jest
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);

      await service.onModuleInit();

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('no active season found!!'),
      );
      expect(exitSpy).not.toHaveBeenCalled();
      expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', []);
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

    describe('BF19 (§73, §75.9): an ended season no longer stops startup; it logs an error', () => {
      // S1 ends 31 Jan 2027 (Riyadh); 1 Feb 00:00 Riyadh = 2027-01-31T21:00Z.
      const s1 = {
        _id: '1',
        seasonId: 1,
        isActive: true,
        endDate: new Date('2027-01-31T20:59:59.000Z'),
        timezone: 'Asia/Riyadh',
      };
      const bootAt = async (iso: string) => {
        jest.useFakeTimers({
          now: new Date(iso),
          doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
        });
        mockRepo.findActive.mockResolvedValueOnce([s1]);
        const exitSpy = jest.spyOn(process, 'exit').mockImplementation(((
          code?: number,
        ) => {
          throw new Error(`exit ${code}`);
        }) as typeof process.exit);
        const errorSpy = jest
          .spyOn(console, 'error')
          .mockImplementation(() => undefined);
        try {
          await service.onModuleInit();
        } finally {
          jest.useRealTimers();
        }
        return { exitSpy, errorSpy };
      };

      it('31 Jan 23:59:59 Riyadh: S1 still running, no error', async () => {
        const { exitSpy, errorSpy } = await bootAt('2027-01-31T20:59:59.000Z');
        expect(exitSpy).not.toHaveBeenCalled();
        expect(errorSpy).not.toHaveBeenCalled();
        expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', [s1]);
      });

      it('1 Feb 00:00 Riyadh and later: logs an error, starts and warms the cache', async () => {
        for (const at of [
          '2027-01-31T21:00:00.000Z',
          '2027-03-15T09:00:00.000Z',
        ]) {
          mockRedis.set.mockClear();
          const { exitSpy, errorSpy } = await bootAt(at);
          expect(exitSpy).not.toHaveBeenCalled();
          expect(errorSpy).toHaveBeenCalledWith(
            expect.stringContaining('season ended!!'),
          );
          expect(mockRedis.set).toHaveBeenCalledWith('season:list:active', [
            s1,
          ]);
          jest.restoreAllMocks();
        }
      });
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
      const active = {
        _id: '1',
        seasonId: 1,
        isActive: true,
        endDate: '2099-12-31T00:00:00.000Z',
      };
      mockRedis.get.mockResolvedValueOnce(JSON.stringify([active]));

      const result = await service.requireActiveSeason();
      expect(result).toEqual(active);
    });

    it('throws 503 NO_ACTIVE_SEASON when no active season', async () => {
      mockRedis.get.mockResolvedValue(JSON.stringify([]));

      const error = await service
        .requireActiveSeason()
        .catch((caught) => caught);

      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(error.getResponse()).toEqual({
        code: 'NO_ACTIVE_SEASON',
        message: 'no active season found!!',
      });
      expect(error.getStatus()).toBe(503);
    });
  });

  describe('BF19 §75.9: current season at the season end (Riyadh)', () => {
    // S1 ends 31 Jan 2027; 1 Feb 00:00 Riyadh = 2027-01-31T21:00Z.
    const s1 = {
      _id: '1',
      seasonId: 1,
      isActive: true,
      endDate: '2027-01-31T20:59:59.000Z',
    };
    const LAST_MS = new Date('2027-01-31T20:59:59.999Z');
    const FEB_1 = new Date('2027-01-31T21:00:00.000Z');
    beforeEach(() => {
      mockRedis.get.mockResolvedValue(JSON.stringify([s1]));
    });

    it('31 Jan 23:59:59.999 Riyadh: S1 is current', async () => {
      expect(await service.currentSeason(LAST_MS)).toMatchObject({
        seasonId: 1,
      });
      expect(await service.requireActiveSeason(LAST_MS)).toMatchObject({
        seasonId: 1,
      });
    });

    it('1 Feb 00:00 Riyadh: no current season, no crash, never the ended id', async () => {
      expect(await service.currentSeason(FEB_1)).toBeNull();
      const error = await service
        .requireActiveSeason(FEB_1)
        .catch((caught) => caught);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect(error.getResponse()).toMatchObject({ code: 'NO_ACTIVE_SEASON' });
    });

    it('a later active season is current after S1 ends', async () => {
      mockRedis.get.mockResolvedValue(
        JSON.stringify([
          s1,
          {
            _id: '2',
            seasonId: 2,
            isActive: true,
            endDate: '2027-03-31T20:59:59.000Z',
          },
        ]),
      );
      expect(await service.currentSeason(FEB_1)).toMatchObject({
        seasonId: 2,
      });
    });
  });
});
