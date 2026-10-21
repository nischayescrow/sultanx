import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressionService } from './rank-progression.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { QueueService } from '../queue/queue.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankProgressionEventType } from './rank-progression.engine';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { JobName, QueueName } from '../queue/queue.constants';

const rewardDoc = {
  gameData: {
    quantity: 1,
    isConsumable: false,
    isTradable: false,
    expiresAt: null,
  },
  assetData: {
    assetName: { en: 'Saqr Title', ar: 'صقر' },
    assetType: AssetType.PLAYER_TITLE,
    assetId: 101,
    description: null,
  },
};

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

  const mockCatalog = {
    findCatalogByRank: jest.fn(),
  };

  const mockRankProgress = {
    createMany: jest.fn().mockResolvedValue(undefined),
  };

  const mockGameData = {
    getGameAndAssetFullDocs: jest.fn(),
  };

  const mockTrxn = {
    grantInventoryCredits: jest.fn().mockResolvedValue(undefined),
    createAuditOnlyMany: jest.fn().mockResolvedValue(undefined),
  };

  const mockQueue = {
    addJob: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressionService,
        { provide: RankConfigService, useValue: mockConfig },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: PlayerRankService, useValue: mockCatalog },
        { provide: RankProgressService, useValue: mockRankProgress },
        { provide: GameDataService, useValue: mockGameData },
        { provide: GameDataTrxnService, useValue: mockTrxn },
        { provide: QueueService, useValue: mockQueue },
      ],
    }).compile();

    service = module.get(RankProgressionService);
  });

  function salikState(overrides: Record<string, unknown> = {}) {
    return {
      seasonId: 1,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 290,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
      ...overrides,
    };
  }

  it('applyToUser persists promoted state, grants new-peak reward, writes audit', async () => {
    mockState.ensureForUser.mockResolvedValueOnce(salikState());
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));
    mockCatalog.findCatalogByRank.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      rewardId: '507f1f77bcf86cd799439022',
    });
    mockGameData.getGameAndAssetFullDocs.mockResolvedValueOnce([rewardDoc]);

    const result = await service.applyToUser('u1', 20);

    expect(result.state.rank).toBe(PlayerRankNo.SAQR);
    // RA Formulas #17: no carry and no demotion shield.
    expect(result.state.rankXp).toBe(0);
    expect(result.state.demotionShieldActive).toBe(false);
    expect(result.grantedRewardRanks).toEqual([PlayerRankNo.SAQR]);
    expect(mockState.updateState).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.I,
        demotionShieldActive: false,
      }),
      1,
      expect.objectContaining({ rank: PlayerRankNo.SALIK }),
    );
    expect(service.fullRankPromotes(result.events)).toHaveLength(1);
    expect(service.fullRankPromotes(result.events)[0].type).toBe(
      RankProgressionEventType.FULL_RANK_PROMOTE,
    );

    expect(mockCatalog.findCatalogByRank).toHaveBeenCalledWith(
      PlayerRankNo.SAQR,
      { rewardId: 1, rank: 1 },
    );
    expect(mockTrxn.grantInventoryCredits).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'u1',
          assetId: 101,
          assetType: AssetType.PLAYER_TITLE,
          quantity: 1,
        }),
      ]),
    );
    expect(mockRankProgress.createMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          userId: 'u1',
          prevRank: PlayerRankNo.SALIK,
          currentRank: PlayerRankNo.SAQR,
          reason: RankProgressReason.PROMOTE,
          seasonId: 1,
          rankXpDelta: 20,
          gameDataTrnxId: expect.any(String),
        }),
      ]),
    );
    expect(mockQueue.addJob).toHaveBeenCalledWith(
      QueueName.GAME_DATA_TRXN,
      JobName.CREATE_ASSET_TRXNS,
      expect.objectContaining({ userId: 'u1' }),
      expect.objectContaining({
        jobId: expect.stringContaining('rank-rewards-u1-'),
      }),
    );
  });

  it('does not grant on re-promote to an already peaked rank, still audits', async () => {
    mockState.ensureForUser.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.III,
      rankXp: 190,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.FURSAN,
      lastRankedMatchAt: null,
    });
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));

    const result = await service.applyToUser('u1', 20);

    expect(result.state.rank).toBe(PlayerRankNo.FURSAN);
    expect(result.grantedRewardRanks).toEqual([]);
    expect(mockCatalog.findCatalogByRank).not.toHaveBeenCalled();
    expect(mockTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    expect(mockQueue.addJob).not.toHaveBeenCalled();
    expect(mockRankProgress.createMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          reason: RankProgressReason.PROMOTE,
          currentRank: PlayerRankNo.FURSAN,
        }),
      ]),
    );
    const [docs] = mockRankProgress.createMany.mock.calls[0];
    expect(docs[0].gameDataTrnxId).toBeUndefined();
  });

  it('writes DEMOTE audit and does not grant on Saqr II → I (no drop to Salik)', async () => {
    mockState.ensureForUser.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.II,
      rankXp: 10,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SAQR,
      lastRankedMatchAt: null,
    });
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));

    const result = await service.applyToUser('u1', -30);

    // Fixture ladder: Saqr 200 per sub-tier → 10 − 30 + 200 = 180.
    expect(result.state).toMatchObject({
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.I,
      rankXp: 180,
    });
    expect(result.grantedRewardRanks).toEqual([]);
    expect(mockTrxn.grantInventoryCredits).not.toHaveBeenCalled();
    expect(mockRankProgress.createMany).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          prevRank: PlayerRankNo.SAQR,
          currentRank: PlayerRankNo.SAQR,
          prevSubTier: RankSubTier.II,
          currentSubTier: RankSubTier.I,
          reason: RankProgressReason.DEMOTE,
          rankXpDelta: -30,
        }),
      ]),
    );
  });

  it('does not write audit or grant when RankXP stays in-tier', async () => {
    mockState.ensureForUser.mockResolvedValueOnce(salikState({ rankXp: 100 }));
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));

    const result = await service.applyToUser('u1', 20);

    expect(result.state.rank).toBe(PlayerRankNo.SALIK);
    expect(result.events).toHaveLength(0);
    expect(result.grantedRewardRanks).toEqual([]);
    expect(mockRankProgress.createMany).not.toHaveBeenCalled();
    expect(mockTrxn.grantInventoryCredits).not.toHaveBeenCalled();
  });
});
