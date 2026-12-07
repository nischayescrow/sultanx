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
import { AssetDataService } from '../assetData/assetData.service';
import { catalogItem, virtualAssetRow } from '../catalog/catalog.data';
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
    ensureForCurrentSeason: jest.fn(),
    ensureForSeasonAt: jest.fn(),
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
  // The M15 item master's rows (an id with no database row yet).
  const catalogRows = (codes: string[]) =>
    Promise.resolve(
      codes
        .map((code) => catalogItem(code))
        .map((item) => (item ? virtualAssetRow(item) : null))
        .filter(Boolean),
    );
  const mockAssetData = {
    findActiveByItemCodes: jest.fn(catalogRows),
  };
  const mockLocal = {
    translate: jest.fn((field: { en?: string }) => field?.en ?? ''),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockAssetData.findActiveByItemCodes.mockImplementation(catalogRows);
    mockState.ensureForCurrentSeason.mockResolvedValue({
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
        { provide: AssetDataService, useValue: mockAssetData },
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

  it('BF21 §95.28: a match counts for the rank season it started in (season_calendar)', async () => {
    // Started 31 Jan 23:58 Riyadh (Season 1), settled after the reset.
    const startedAt = new Date('2027-01-31T20:58:00.000Z');
    mockState.ensureForSeasonAt.mockResolvedValueOnce({
      seasonId: 1,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 200,
      duelWinStreak: 0,
    });
    mockUser.findLeanById.mockResolvedValue(null);
    await service.applyForSettledMatch({
      userId: USER_ID,
      matchId: MATCH_ID,
      gameModeIdentity: RankedMode.DRIFT_DUEL,
      roomType: RoomType.ONLINE_ROOM,
      startedAt,
      dto: { match_id: MATCH_ID, position: 1 },
      peers: [{ userId: USER_ID, driftScore: 3000, position: 1 }],
    });
    expect(mockState.ensureForSeasonAt).toHaveBeenCalledWith(
      USER_ID,
      startedAt,
    );
    expect(mockState.ensureForCurrentSeason).not.toHaveBeenCalled();
    expect(mockProgression.applyToUser).toHaveBeenCalledWith(
      USER_ID,
      40,
      expect.objectContaining({ seasonId: 1 }),
    );
  });

  it('BF19 §75.9: no current season = no RankXP, no crash', async () => {
    mockState.ensureForCurrentSeason.mockResolvedValueOnce(null);
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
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
    expect(result).toBeNull();
    expect(mockCalc.calculate).not.toHaveBeenCalled();
    expect(mockProgression.applyToUser).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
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
    mockPlayerRank.findByRank.mockResolvedValueOnce({
      rank: PlayerRankNo.SAQR,
      displayName: 'Saqr',
    });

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

    // The GDD rank-up item (NFR-013), as the grant gives it.
    expect(result?.rankPopUp).toEqual({
      current_rank: PlayerRankNo.SAQR,
      rank_name: 'Saqr',
      assetType: AssetType.NAME_FRAME,
      assetId: 1013,
      assetName: 'Saqr Wing Name Frame',
    });
    expect(result?.rankPopUp).not.toHaveProperty('previous_rank');
    expect(result?.rankPopUp).not.toHaveProperty('amt_text');
    expect(mockGameData.getGameAndAssetFullDocs).not.toHaveBeenCalled();
  });

  /** Settles a Drift Duel that promotes the Captain to `toRank` (a new peak). */
  const promoteTo = async (toRank: PlayerRankNo, displayName: string) => {
    mockProgression.applyToUser.mockResolvedValueOnce({
      previous: {
        rank: toRank + 1,
        subTier: RankSubTier.III,
        rankXp: 280,
      },
      state: {
        rank: toRank,
        subTier: RankSubTier.I,
        rankXp: 20,
        demotionShieldActive: false,
        duelWinStreak: 3,
        peakRankThisSeason: toRank,
      },
      events: [
        {
          type: RankProgressionEventType.FULL_RANK_PROMOTE,
          fromRank: toRank + 1,
          toRank,
          toSubTier: RankSubTier.I,
        },
      ],
      grantedRewardRanks: [toRank],
    });
    mockPlayerRank.findByRank.mockResolvedValueOnce({
      rank: toRank,
      displayName,
    });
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
    return result?.rankPopUp;
  };

  it('Ameer rankPopUp shows the DEC-041 decal (not the cut stamp)', async () => {
    expect(await promoteTo(PlayerRankNo.AMEER, 'Ameer')).toEqual({
      current_rank: PlayerRankNo.AMEER,
      rank_name: 'Ameer',
      assetType: AssetType.DECAL,
      assetId: 1041,
      assetName: "Ameer's Royal Seal Decal",
    });
    expect(mockAssetData.findActiveByItemCodes).toHaveBeenCalledWith([
      'DEC-041',
    ]);
  });

  it('rankPopUp falls back to the player-rank reward when the GDD item has no row', async () => {
    mockAssetData.findActiveByItemCodes.mockResolvedValueOnce([]);
    mockPlayerRank.findCatalogByRank.mockResolvedValueOnce({
      rewardId: '507f1f77bcf86cd799439020',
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
    expect(await promoteTo(PlayerRankNo.MALIK, 'Malik')).toEqual({
      current_rank: PlayerRankNo.MALIK,
      rank_name: 'Malik',
      assetType: AssetType.NAME_FRAME,
      assetId: 12001,
      assetName: 'NAME FRAME',
    });
    expect(mockGameData.getGameAndAssetFullDocs).toHaveBeenCalledWith([
      '507f1f77bcf86cd799439020',
    ]);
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
