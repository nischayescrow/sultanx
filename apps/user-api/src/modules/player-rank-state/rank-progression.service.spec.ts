import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressionService } from './rank-progression.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RankRewardService } from '../reward-grant/rank-reward.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { RankProgressionEventType } from './rank-progression.engine';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';

/** The item part of an `onFullRankPromotion` result. */
const itemGrant = (
  status: RewardGrantItemStatus,
  created = true,
  grantId = '6a0000000000000000000001',
) => ({
  grantId,
  grantKey: 'rank_item:u1:5',
  kind: 'rank_item',
  created,
  rc: null,
  item: {
    itemCode: 'NFR-013',
    status,
    assetType: 'player_title',
    assetId: 101,
  },
});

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

  const mockRankProgress = {
    createMany: jest.fn().mockResolvedValue(undefined),
  };

  const mockRankRewards = {
    onFullRankPromotion: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressionService,
        { provide: RankConfigService, useValue: mockConfig },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: RankProgressService, useValue: mockRankProgress },
        { provide: RankRewardService, useValue: mockRankRewards },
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
    mockRankRewards.onFullRankPromotion.mockResolvedValueOnce({
      item: itemGrant(RewardGrantItemStatus.GRANTED),
    });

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

    // G01: promotion RC (per season) + the first-ever guarded item (MF5).
    expect(mockRankRewards.onFullRankPromotion).toHaveBeenCalledWith(
      'u1',
      1,
      PlayerRankNo.SAQR,
      { matchId: undefined },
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
          gameDataTrnxId: '6a0000000000000000000001',
        }),
      ]),
    );
  });

  it('a re-climb in a later season gets no second rank-up item (first promotion ever only)', async () => {
    mockState.ensureForUser.mockResolvedValueOnce(salikState({ seasonId: 2 }));
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 2,
    }));
    // The (player, rank) grant key was paid in season 1.
    mockRankRewards.onFullRankPromotion.mockResolvedValueOnce({
      item: itemGrant(RewardGrantItemStatus.GRANTED, false),
    });

    const result = await service.applyToUser('u1', 20, { seasonId: 2 });

    expect(result.state.rank).toBe(PlayerRankNo.SAQR);
    expect(result.grantedRewardRanks).toEqual([]);
    const [docs] = mockRankProgress.createMany.mock.calls[0];
    expect(docs[0]).toMatchObject({
      seasonId: 2,
      reason: RankProgressReason.PROMOTE,
    });
    expect(docs[0].gameDataTrnxId).toBeUndefined();
  });

  it('an item already owned or waiting for the catalog: already_owned is not a grant, pending_catalog is', async () => {
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));
    mockState.ensureForUser.mockResolvedValueOnce(salikState());
    mockRankRewards.onFullRankPromotion.mockResolvedValueOnce({
      item: itemGrant(RewardGrantItemStatus.ALREADY_OWNED),
    });
    expect((await service.applyToUser('u1', 20)).grantedRewardRanks).toEqual(
      [],
    );

    mockState.ensureForUser.mockResolvedValueOnce(salikState());
    mockRankRewards.onFullRankPromotion.mockResolvedValueOnce({
      item: itemGrant(RewardGrantItemStatus.PENDING_CATALOG),
    });
    expect((await service.applyToUser('u1', 20)).grantedRewardRanks).toEqual([
      PlayerRankNo.SAQR,
    ]);
    const [docs] = mockRankProgress.createMany.mock.calls[1];
    expect(docs[0].gameDataTrnxId).toBeUndefined();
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
    expect(mockRankRewards.onFullRankPromotion).not.toHaveBeenCalled();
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
    expect(mockRankRewards.onFullRankPromotion).not.toHaveBeenCalled();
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
    expect(mockRankRewards.onFullRankPromotion).not.toHaveBeenCalled();
  });
});
