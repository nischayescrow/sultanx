import { Test, TestingModule } from '@nestjs/testing';
import { RankProgressionService } from './rank-progression.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { RankRewardService } from '../reward-grant/rank-reward.service';
import { RewardGrantItemStatus } from '../reward-grant/schemas/reward-grant.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { buildLegacyRankConfigPayload } from './testing/legacy-rank-config.fixture';

/**
 * M28 R2 (Nischay's review, 2026-12-12): settle marked the RANK step done
 * before applying the RXP, so a throw inside it lost that match's RXP for
 * good; applying it again was no answer, as `applyToUser` is not idempotent.
 * `oncePerMatch` writes the RXP and the match id in one update, so a retry
 * after the write changes nothing, and `before` (saved by settle) gives the
 * retry the same result as the first attempt.
 */
describe('RankProgressionService.applyToUser: once per match', () => {
  let service: RankProgressionService;

  const mockState = {
    resolveSeasonId: jest.fn().mockResolvedValue(1),
    ensureForUser: jest.fn(),
    updateState: jest.fn(),
    updateStateOnce: jest.fn(),
  };
  const mockRankProgress = { createMany: jest.fn() };
  const mockRankRewards = { onFullRankPromotion: jest.fn() };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankProgressionService,
        {
          provide: RankConfigService,
          useValue: {
            getActive: jest
              .fn()
              .mockResolvedValue(buildLegacyRankConfigPayload()),
          },
        },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: RankProgressService, useValue: mockRankProgress },
        { provide: RankRewardService, useValue: mockRankRewards },
      ],
    }).compile();
    service = module.get(RankProgressionService);
  });

  function salik(rankXp: number, extra: Record<string, unknown> = {}) {
    return {
      seasonId: 1,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
      ...extra,
    } as never;
  }

  it('first attempt: the RXP and the match id go in one write; rewards and audits run', async () => {
    const state = salik(290);
    mockState.updateStateOnce.mockImplementation(async (_u, patch) => ({
      doc: { ...patch, seasonId: 1, rankedMatchIds: ['m1'] },
      applied: true,
    }));
    mockRankRewards.onFullRankPromotion.mockResolvedValueOnce({
      item: {
        grantId: 'g1',
        created: true,
        item: { status: RewardGrantItemStatus.GRANTED },
      },
    });
    mockRankProgress.createMany.mockResolvedValueOnce(undefined);

    const res = await service.applyToUser('u1', 20, {
      matchId: 'm1',
      currentState: state,
      oncePerMatch: true,
    });

    expect(res.applied).toBe(true);
    expect(res.state.rank).toBe(PlayerRankNo.SAQR);
    expect(mockState.updateState).not.toHaveBeenCalled();
    expect(mockState.updateStateOnce).toHaveBeenCalledWith(
      'u1',
      expect.objectContaining({ rank: PlayerRankNo.SAQR, rankXp: 0 }),
      1,
      state,
      'm1',
    );
    expect(res.grantedRewardRanks).toEqual([PlayerRankNo.SAQR]);
    expect(mockRankProgress.createMany).toHaveBeenCalledTimes(1);
  });

  it('retry after the write: nothing written or granted again; the result starts from the saved ladder', async () => {
    // The row already holds the match: Saqr I at 0 after the promotion.
    const now = salik(0, {
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.I,
      peakRankThisSeason: PlayerRankNo.SAQR,
      rankedMatchIds: ['m1'],
    });
    const before = {
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 290,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
    };
    mockState.updateStateOnce.mockResolvedValueOnce({
      doc: now,
      applied: false,
    });

    const res = await service.applyToUser('u1', 20, {
      matchId: 'm1',
      currentState: now,
      oncePerMatch: true,
      before,
    });

    expect(res.applied).toBe(false);
    expect(res.previous).toEqual(before);
    // the same promotion the first attempt showed
    expect(res.state.rank).toBe(PlayerRankNo.SAQR);
    expect(res.events.length).toBeGreaterThan(0);
    expect(res.persisted).toBe(now);
    expect(res.grantedRewardRanks).toEqual([]);
    expect(mockRankRewards.onFullRankPromotion).not.toHaveBeenCalled();
    expect(mockRankProgress.createMany).not.toHaveBeenCalled();
  });

  it('a reward or audit failure after the write is logged, not thrown (a retry could not redo it)', async () => {
    mockState.updateStateOnce.mockImplementation(async (_u, patch) => ({
      doc: { ...patch, seasonId: 1 },
      applied: true,
    }));
    mockRankRewards.onFullRankPromotion.mockRejectedValueOnce(
      new Error('grant down'),
    );
    const error = jest
      .spyOn(
        (service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    const res = await service.applyToUser('u1', 20, {
      matchId: 'm1',
      currentState: salik(290),
      oncePerMatch: true,
    });

    expect(res.applied).toBe(true);
    expect(res.grantedRewardRanks).toEqual([]);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining(
        'rank rewards user=u1 match=m1: Error: grant down',
      ),
    );
  });

  it('without oncePerMatch nothing changes for other callers: updateState, errors thrown', async () => {
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));
    mockRankRewards.onFullRankPromotion.mockRejectedValueOnce(
      new Error('grant down'),
    );

    await expect(
      service.applyToUser('u1', 20, {
        matchId: 'm1',
        currentState: salik(290),
      }),
    ).rejects.toThrow('grant down');
    expect(mockState.updateState).toHaveBeenCalledTimes(1);
    expect(mockState.updateStateOnce).not.toHaveBeenCalled();
  });

  it('`before` is ignored without oncePerMatch', async () => {
    mockState.updateState.mockImplementation(async (_u, patch) => ({
      ...patch,
      seasonId: 1,
    }));
    const res = await service.applyToUser('u1', 20, {
      currentState: salik(100),
      before: salik(290) as never,
    });
    expect(res.previous.rankXp).toBe(100);
    expect(res.applied).toBe(true);
  });
});
