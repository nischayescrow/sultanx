import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressionService } from './rank-progression.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildDefaultRankConfigPayload } from '../rank-config/defaults/default-rank-config';
import { RankProgressionEventType } from './rank-progression.engine';

describe('RankProgressionService', () => {
  let service: RankProgressionService;

  const mockConfig = {
    getActive: jest.fn().mockResolvedValue(buildDefaultRankConfigPayload()),
  };

  const mockState = {
    resolveSeasonId: jest.fn().mockResolvedValue(1),
    ensureForUser: jest.fn(),
    updateState: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressionService,
        { provide: RankConfigService, useValue: mockConfig },
        { provide: PlayerRankStateService, useValue: mockState },
      ],
    }).compile();

    service = module.get(RankProgressionService);
  });

  it('applyToUser persists promoted state and returns events', async () => {
    mockState.ensureForUser.mockResolvedValueOnce({
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 290,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
    });
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));

    const result = await service.applyToUser('u1', 20);

    expect(result.state.rank).toBe(PlayerRankNo.SAQR);
    expect(result.state.demotionShieldActive).toBe(true);
    expect(mockState.updateState).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        demotionShieldActive: true,
      }),
      1,
    );
    expect(service.fullRankPromotes(result.events)).toHaveLength(1);
    expect(service.fullRankPromotes(result.events)[0].type).toBe(
      RankProgressionEventType.FULL_RANK_PROMOTE,
    );
  });
});
