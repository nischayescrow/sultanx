import { Test, TestingModule } from '@nestjs/testing';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { SeasonService } from '../season/season.service';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { TEMP_SEASON_ID } from '../season/season.constants';
import { RankConfigService } from '../rank-config/rank-config.service';
import { buildDefaultRankConfigPayload } from '../rank-config/defaults/default-rank-config';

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
    existsByPlayerId: jest.fn(),
  };

  const mockRedis = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn().mockResolvedValue(undefined),
    del: jest.fn().mockResolvedValue(undefined),
    delPattern: jest.fn().mockResolvedValue(undefined),
  };

  const mockRankConfig = {
    getActive: jest.fn().mockResolvedValue(buildDefaultRankConfigPayload()),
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
        { provide: RankConfigService, useValue: mockRankConfig },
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

  it('getMyClientView returns ladder fields and xpPerSubTier', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValue({
      seasonId: TEMP_SEASON_ID,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 120,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
      placementRemaining: 0,
    });

    const view = await service.getMyClientView('u1');
    expect(view).toEqual(
      expect.objectContaining({
        seasonId: TEMP_SEASON_ID,
        rank: PlayerRankNo.SALIK,
        rankXp: 120,
        xpPerSubTier: 300,
        rankXpTarget: 300,
        placementBadge: false,
        placementRemaining: 0,
      }),
    );
  });

  it('deleteByUserId invalidates per-season and all-user cache keys', async () => {
    mockRepo.findByUserId.mockResolvedValueOnce([{ seasonId: TEMP_SEASON_ID }]);
    mockRepo.deleteByUserId.mockResolvedValueOnce({ deletedCount: 1 });

    await service.deleteByUserId('u1');
    expect(mockRedis.del).toHaveBeenCalledWith(
      `playerRankState:u1:${TEMP_SEASON_ID}`,
    );
    expect(mockRedis.delPattern).toHaveBeenCalledWith('playerRankState:u1:*');
  });
});
