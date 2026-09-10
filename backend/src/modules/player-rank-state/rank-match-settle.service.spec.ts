import { Test, TestingModule } from '@nestjs/testing';
import { RankMatchSettleService } from './rank-match-settle.service';
import { RankXpCalculatorService } from '../rank-config/rank-xp-calculator.service';
import { RankConfigService } from '../rank-config/rank-config.service';
import { RankProgressionService } from './rank-progression.service';
import { PlayerRankStateService } from './player-rank-state.service';
import { UserService } from '../user/user.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { RankedMode } from '../rank-config/types/rank-xp.types';
import { RoomType } from '../match-player-data/schemas/match-players-data.schema';
import { DoNotFinishReason } from '../match-player-data/schemas/match-players-data.schema';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import { LocalizationService } from '../localization/localization.service';
import { RankProgressionEventType } from './rank-progression.engine';
import { AssetType } from '../assetData/schemas/assetData.schema';

const USER_ID = '507f1f77bcf86cd799439011';
const OPP_ID = '507f1f77bcf86cd799439099';
const MATCH_ID = '507f1f77bcf86cd799439012';

describe('RankMatchSettleService', () => {
  let service: RankMatchSettleService;

  const mockCalc = {
    calculate: jest.fn(),
    preview: jest.fn(),
  };
  const mockProgression = {
    applyToUser: jest.fn(),
  };
  const mockState = {
    ensureForUser: jest.fn(),
  };
  const mockConfig = {
    getActive: jest.fn(),
  };
  const mockUser = {
    findLeanById: jest.fn(),
  };
  const mockPlayerRank = {
    findByRank: jest.fn(),
    findCatalogByRank: jest.fn(),
  };
  const mockGameData = {
    getGameAndAssetFullDocs: jest.fn(),
  };
  const mockLocal = {
    translate: jest.fn((field: { en?: string }) => field?.en ?? ''),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockState.ensureForUser.mockResolvedValue({
      seasonId: 1,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 200,
      duelWinStreak: 2,
    });
    mockConfig.getActive.mockResolvedValue({ ladder: [] });
    mockCalc.calculate.mockReturnValue({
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
        { provide: RankConfigService, useValue: mockConfig },
        { provide: RankProgressionService, useValue: mockProgression },
        { provide: PlayerRankStateService, useValue: mockState },
        { provide: UserService, useValue: mockUser },
        { provide: PlayerRankService, useValue: mockPlayerRank },
        { provide: GameDataService, useValue: mockGameData },
        { provide: LocalizationService, useValue: mockLocal },
      ],
    }).compile();

    service = module.get(RankMatchSettleService);
  });

  it('returns null for FreeToPlay / Training / private / custom rooms', async () => {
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

    await expect(
      service.applyForSettledMatch({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.ONLINE_ROOM,
        isPrivateRoom: true,
        dto: { match_id: MATCH_ID, position: 1 },
        peers: [],
      }),
    ).resolves.toBeNull();

    await expect(
      service.applyForSettledMatch({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: RankedMode.DRIFT_DUEL,
        roomType: RoomType.CREATED_ROOM,
        isPrivateRoom: false,
        dto: { match_id: MATCH_ID, position: 1 },
        peers: [],
      }),
    ).resolves.toBeNull();

    await expect(
      service.applyForSettledMatch({
        userId: USER_ID,
        matchId: MATCH_ID,
        gameModeIdentity: RankedMode.ELIMINATION,
        roomType: RoomType.JOINED_ROOM,
        isPrivateRoom: false,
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

    expect(mockCalc.calculate).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: RankedMode.DRIFT_DUEL,
        playerRank: PlayerRankNo.SALIK,
        opponentRank: PlayerRankNo.SAQR,
        opponentDriftScore: 1200,
        duelWinStreakBeforeMatch: 2,
      }),
      expect.anything(),
    );
    expect(mockProgression.applyToUser).toHaveBeenCalledWith(
      USER_ID,
      40,
      expect.objectContaining({
        matchId: MATCH_ID,
        duelWinStreakAfterMatch: 3,
        seasonId: 1,
        config: expect.anything(),
        currentState: expect.objectContaining({ seasonId: 1 }),
      }),
    );
    expect(result?.rankXpDelta).toBe(40);
    expect(result?.current.rankXp).toBe(240);
    expect(result?.rankPopUp).toBeUndefined();
  });

  it('returns rankPopUp when a new peak full-rank reward is granted', async () => {
    mockProgression.applyToUser.mockResolvedValueOnce({
      previous: {
        rank: PlayerRankNo.SALIK,
        subTier: RankSubTier.NONE,
        rankXp: 280,
      },
      state: {
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.NONE,
        rankXp: 20,
        demotionShieldActive: false,
        duelWinStreak: 3,
        peakRankThisSeason: PlayerRankNo.SAQR,
      },
      events: [
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE,
          fromRank: PlayerRankNo.SALIK,
          toRank: PlayerRankNo.SAQR,
          toSubTier: RankSubTier.NONE,
        },
      ],
      grantedRewardRanks: [PlayerRankNo.SAQR],
    });
    mockPlayerRank.findCatalogByRank.mockResolvedValueOnce({
      rewardId: '507f1f77bcf86cd799439020',
    });
    mockPlayerRank.findByRank.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      displayName: 'Saqr',
    });
    mockGameData.getGameAndAssetFullDocs.mockResolvedValueOnce([
      {
        gameData: { quantity: 1 },
        assetData: {
          assetType: AssetType.NAME_FRAME,
          assetId: 12001,
          assetName: { en: 'NAME FRAME', ar: 'إطار الاسم' },
        },
      },
    ]);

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
      },
      peers: [],
    });

    expect(result?.rankPopUp).toEqual({
      current_rank: PlayerRankNo.SAQR,
      rank_name: 'Saqr',
      assetType: AssetType.NAME_FRAME,
      assetId: 12001,
      assetName: 'NAME FRAME',
    });
    expect(result?.rankPopUp).not.toHaveProperty('previous_rank');
    expect(result?.rankPopUp).not.toHaveProperty('amt_text');
  });

  it('quit applies calculator total (penalty) and resets duel streak', async () => {
    mockCalc.calculate.mockReturnValueOnce({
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
