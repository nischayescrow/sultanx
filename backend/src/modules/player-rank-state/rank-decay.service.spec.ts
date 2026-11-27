import { Test, TestingModule } from '@nestjs/testing';
import { RankDecayService } from './rank-decay.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { RankProgressService } from '../rank-progress/rank-progress.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { RankProgressReason } from '../rank-progress/schemas/rank-progress.schema';
import { buildDefaultRankConfigPayload } from '../rank-config/defaults/default-rank-config';

const USER_ID = '507f1f77bcf86cd799439011';
const ROW_ID = '507f1f77bcf86cd7994390aa';

describe('RankDecayService', () => {
  let service: RankDecayService;

  const mockConfig = {
    getActive: jest.fn().mockResolvedValue(buildDefaultRankConfigPayload()),
  };
  const mockState = {
    currentSeasonId: jest.fn().mockResolvedValue(1),
    updateState: jest.fn().mockResolvedValue({}),
  };
  const mockRepo = {
    findDecayCandidates: jest.fn(),
  };
  const mockProgress = {
    createMany: jest.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankDecayService,
        { provide: RankConfigService, useValue: mockConfig },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: PlayerRankStateRepository, useValue: mockRepo },
        { provide: RankProgressService, useValue: mockProgress },
      ],
    }).compile();

    service = module.get(RankDecayService);
  });

  it('BF19 §75.9: no current season = nothing scanned, no crash', async () => {
    mockState.currentSeasonId.mockResolvedValueOnce(null);
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    await expect(service.runDailyDecay()).resolves.toEqual({
      seasonId: null,
      scanned: 0,
      decayed: 0,
    });
    expect(mockRepo.findDecayCandidates).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('decays Sultan X RankXP, writes DECAY audit, does not change rank', async () => {
    const now = new Date('2026-01-09T00:00:00.000Z');
    mockRepo.findDecayCandidates.mockResolvedValue([
      {
        _id: ROW_ID,
        userId: USER_ID,
        seasonId: 1,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
        rankXp: 400,
        lastRankedMatchAt: new Date('2026-01-01T00:00:00.000Z'),
        lastDecayAt: null,
      },
    ]);

    const result = await service.runDailyDecay(now);

    expect(result).toEqual({ seasonId: 1, scanned: 1, decayed: 1 });
    expect(mockState.updateState).toHaveBeenCalledWith(
      USER_ID,
      {
        rankXp: 380,
        lastDecayAt: now,
      },
      1,
    );
    expect(mockProgress.createMany).toHaveBeenCalledWith([
      expect.objectContaining({
        userId: USER_ID,
        prevRank: PlayerRankNo.SULTAN_X,
        currentRank: PlayerRankNo.SULTAN_X,
        reason: RankProgressReason.DECAY,
        rankXpDelta: -20,
        seasonId: 1,
      }),
    ]);
  });

  it('skips candidates still inside grace', async () => {
    mockRepo.findDecayCandidates.mockResolvedValue([
      {
        _id: ROW_ID,
        userId: USER_ID,
        rank: PlayerRankNo.SULTAN_X,
        subTier: RankSubTier.NONE,
        rankXp: 400,
        lastRankedMatchAt: new Date('2026-01-08T00:00:00.000Z'),
        lastDecayAt: null,
      },
    ]);

    const result = await service.runDailyDecay(
      new Date('2026-01-09T00:00:00.000Z'),
    );

    expect(result.scanned).toBe(1);
    expect(result.decayed).toBe(0);
    expect(mockState.updateState).not.toHaveBeenCalled();
    expect(mockProgress.createMany).not.toHaveBeenCalled();
  });
});
