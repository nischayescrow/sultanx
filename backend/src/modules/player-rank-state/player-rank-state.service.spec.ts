import { Test, TestingModule } from '@nestjs/testing';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { SeasonService } from '../season/season.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { TEMP_SEASON_ID } from '../season/season.constants';

describe('PlayerRankStateService', () => {
  let service: PlayerRankStateService;

  const mockRepo = {
    findByUserAndSeason: jest.fn(),
    requireByUserAndSeason: jest.fn(),
    findByUserId: jest.fn(),
    create: jest.fn(),
    updateByUserAndSeason: jest.fn(),
    deleteByUserId: jest.fn(),
  };

  const mockSeason = {
    requireActiveSeason: jest.fn().mockResolvedValue({
      seasonId: TEMP_SEASON_ID,
      isActive: true,
    }),
  };

  const mockUser = {
    findLeanById: jest.fn(),
    updateById: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerRankStateService,
        { provide: PlayerRankStateRepository, useValue: mockRepo },
        { provide: SeasonService, useValue: mockSeason },
        { provide: UserService, useValue: mockUser },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    service = module.get(PlayerRankStateService);
  });

  it('returns existing state from ensureForUser', async () => {
    const existing = {
      userId: 'u1',
      seasonId: TEMP_SEASON_ID,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 0,
    };
    mockRepo.findByUserAndSeason.mockResolvedValueOnce(existing);

    const result = await service.ensureForUser('u1');
    expect(result).toEqual(existing);
    expect(mockRepo.create).not.toHaveBeenCalled();
  });

  it('creates Salik state when missing', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
    mockUser.findLeanById.mockResolvedValueOnce({ rank: PlayerRankNo.SALIK });
    const created = {
      toObject: () => ({
        userId: 'u1',
        seasonId: TEMP_SEASON_ID,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 0,
        peakRankThisSeason: PlayerRankNo.SALIK,
      }),
    };
    mockRepo.create.mockResolvedValueOnce(created);

    const result = await service.ensureForUser('u1');
    expect(mockRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        seasonId: TEMP_SEASON_ID,
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        placementRemaining: 0,
      }),
    );
    expect(result.rank).toBe(PlayerRankNo.SALIK);
  });

  it('seeds from existing User.rank when creating', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
    mockUser.findLeanById.mockResolvedValueOnce({ rank: PlayerRankNo.SAQR });
    mockRepo.create.mockResolvedValueOnce({
      toObject: () => ({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        peakRankThisSeason: PlayerRankNo.SAQR,
      }),
    });

    await service.ensureForUser('u1');
    expect(mockRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        peakRankThisSeason: PlayerRankNo.SAQR,
      }),
    );
  });

  it('syncUserDisplayRank updates user when rank differs', async () => {
    mockUser.findLeanById.mockResolvedValueOnce({ rank: PlayerRankNo.SALIK });
    mockUser.updateById.mockResolvedValueOnce({});

    await service.syncUserDisplayRank('u1', PlayerRankNo.SAQR);
    expect(mockUser.updateById).toHaveBeenCalledWith('u1', {
      rank: PlayerRankNo.SAQR,
    });
  });

  it('syncUserDisplayRank no-ops when rank unchanged', async () => {
    mockUser.findLeanById.mockResolvedValueOnce({ rank: PlayerRankNo.SAQR });
    await service.syncUserDisplayRank('u1', PlayerRankNo.SAQR);
    expect(mockUser.updateById).not.toHaveBeenCalled();
  });

  it('updateState syncs User.rank on full rank change', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValueOnce({
      rank: PlayerRankNo.SALIK,
      peakRankThisSeason: PlayerRankNo.SALIK,
    });
    mockRepo.updateByUserAndSeason.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      peakRankThisSeason: PlayerRankNo.SAQR,
    });
    mockUser.findLeanById.mockResolvedValue({ rank: PlayerRankNo.SALIK });
    mockUser.updateById.mockResolvedValue({});

    await service.updateState('u1', { rank: PlayerRankNo.SAQR });

    expect(mockRepo.updateByUserAndSeason).toHaveBeenCalledWith(
      'u1',
      TEMP_SEASON_ID,
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        peakRankThisSeason: PlayerRankNo.SAQR,
      }),
    );
    expect(mockUser.updateById).toHaveBeenCalledWith('u1', {
      rank: PlayerRankNo.SAQR,
    });
  });
});
