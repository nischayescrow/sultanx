import { Test, TestingModule } from '@nestjs/testing';
import { RankMatchSettleService } from './rank-match-settle.service';
import { RankXpCalculatorService } from '../rank-config/rank-xp-calculator.service';
import { RankProgressionService } from './rank-progression.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { UserService } from '../user/user.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { RankedMode } from '../rank-config/types/rank-xp.types';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import { DoNotFinishReason } from '../match-player-data/schemas/match-players-data.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const OPP_ID = '507f1f77bcf86cd799439099';
const MATCH_ID = '507f1f77bcf86cd799439012';

describe('RankMatchSettleService', () => {
  let service: RankMatchSettleService;

  const mockCalc = {
    preview: jest.fn(),
  };
  const mockProgression = {
    applyToUser: jest.fn(),
  };
  const mockState = {
    ensureForUser: jest.fn(),
  };
  const mockUser = {
    findLeanById: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockState.ensureForUser.mockResolvedValue({
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 200,
      duelWinStreak: 2,
    });
    mockCalc.preview.mockResolvedValue({
      mode: RankedMode.DRIFT_DUEL,
      total_rank_xp: 40,
    });
    mockProgression.applyToUser.mockResolvedValue({
      previous: {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 200,
      },
      state: {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 240,
        demotionShieldActive: false,
        duelWinStreak: 3,
        peakRankThisSeason: PlayerRankNo.SALIK,
      },
      events: [],
      grantedRewardRanks: [],
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RankMatchSettleService,
        { provide: RankXpCalculatorService, useValue: mockCalc },
        { provide: RankProgressionService, useValue: mockProgression },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: UserService, useValue: mockUser },
      ],
    }).compile();

    service = module.get(RankMatchSettleService);
  });

  it('returns null for FreeToPlay / Training', async () => {
    await expect(
      service.applyForSettledMatch({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: 'FreeToPlay',
        dto: { match_id: MATCH_ID, position: 1 },
        peers: [],
      }),
    ).resolves.toBeNull();

    await expect(
      service.applyForSettledMatch({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.TRAINING,
        dto: { match_id: MATCH_ID, position: 1 },
        peers: [],
      }),
    ).resolves.toBeNull();

    expect(mockProgression.applyToUser).not.toHaveBeenCalled();
  });

  it('applies Drift Duel RankXP with streak and matchId', async () => {
    mockUser.findLeanById.mockResolvedValueOnce({ rank: PlayerRankNo.SAQR });

    const result = await service.applyForSettledMatch({
      userId: USER_ID,
      matchId: MATCH_ID,
      gameModeIdentity: RankedMode.DRIFT_DUEL,
      roomType: RoomType.ONLINE_ROOM,
      dto: {
        match_id: MATCH_ID,
        position: 1,
        dnf_reason: DoNotFinishReason.NONE,
        drift_score: 3000,
        peak_drift_speed: 140,
        highest_single_drift_score: 800,
      },
      peers: [
        { userId: USER_ID, driftScore: 3000, position: 1 },
        { userId: OPP_ID, driftScore: 1200, position: 2 },
      ],
    });

    expect(mockCalc.preview).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: RankedMode.DRIFT_DUEL,
        playerRank: PlayerRankNo.SALIK,
        opponentRank: PlayerRankNo.SAQR,
        opponentDriftScore: 1200,
        duelWinStreakBeforeMatch: 2,
      }),
    );
    expect(mockProgression.applyToUser).toHaveBeenCalledWith(
      USER_ID,
      40,
      expect.objectContaining({
        matchId: MATCH_ID,
        duelWinStreakAfterMatch: 3,
      }),
    );
    expect(result?.rankXpDelta).toBe(40);
    expect(result?.current.rankXp).toBe(240);
  });

  it('quit applies calculator total (penalty) and resets duel streak', async () => {
    mockCalc.preview.mockResolvedValueOnce({
      mode: RankedMode.DRIFT_DUEL,
      total_rank_xp: -30,
      overridden: true,
    });

    await service.applyForSettledMatch({
      userId: USER_ID,
      matchId: MATCH_ID,
      gameModeIdentity: RankedMode.DRIFT_DUEL,
      dto: {
        match_id: MATCH_ID,
        position: 2,
        dnf_reason: DoNotFinishReason.QUIT,
        drift_score: 100,
      },
      peers: [],
    });

    expect(mockProgression.applyToUser).toHaveBeenCalledWith(
      USER_ID,
      -30,
      expect.objectContaining({
        matchId: MATCH_ID,
        duelWinStreakAfterMatch: 0,
      }),
    );
  });
});
