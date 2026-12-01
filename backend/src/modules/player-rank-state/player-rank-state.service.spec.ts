import { Test, TestingModule } from '@nestjs/testing';
import { PlayerRankStateService } from './player-rank-state.service';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';
import { RankSeasonService } from '../season/rank-season.service';
import { RemoteConfigService } from '../config/config.service';
import { RANK_DEFAULTS } from '../config/keys/rank.schema';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { RankSubTier } from './schemas/player-rank-state.schema';
import { TEMP_SEASON_ID } from '../season/season.constants';
import { RankConfigService } from '../rank-config/rank-config.service';
import { buildLegacyRankConfigPayload as buildDefaultRankConfigPayload } from './testing/legacy-rank-config.fixture';
import { buildDefaultRankConfigPayload as buildGddRankConfigPayload } from '../rank-config/defaults/default-rank-config';
import { PlayerRankService } from '../player-rank/player-rank.service';
import { GameDataService } from '../gameData/gameData.service';
import { AssetDataService } from '../assetData/assetData.service';
import { catalogItem, virtualAssetRow } from '../catalog/catalog.data';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('PlayerRankStateService', () => {
  let service: PlayerRankStateService;

  const mockRepo = {
    findByUserAndSeason: jest.fn(),
    requireByUserAndSeason: jest.fn(),
    findByUserId: jest.fn(),
    create: jest.fn(),
    updateByUserAndSeason: jest.fn(),
    deleteByUserId: jest.fn(),
    findLatestBefore: jest.fn().mockResolvedValue(null),
  };

  // BF21: the rank season comes from season_calendar (RankSeasonService).
  const seasonView = {
    seasonId: TEMP_SEASON_ID,
    name: { en: 'Season I (Temp)', ar: 'الموسم الأول' },
    totalWeeks: 8,
    startDate: new Date('2026-01-01T00:00:00.000Z'),
    endDate: new Date('2099-12-31T23:59:59.000Z'),
    endsAt: new Date('2100-01-01T00:00:00.000Z'),
    isActive: true,
    preLaunch: false,
  };
  const mockRankSeasons = {
    seasonIdAt: jest.fn(),
    bySeasonId: jest.fn(),
  };
  const mockConfig = {
    get: jest.fn(),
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

  const mockPlayerRank = {
    findAll: jest.fn().mockResolvedValue(
      [
        [PlayerRankNo.SALIK, 'Salik', 'سالك'],
        [PlayerRankNo.SAQR, 'Saqr', 'صقر'],
        [PlayerRankNo.FURSAN, 'Fursan', 'فرسان'],
        [PlayerRankNo.AMEER, 'Ameer', 'أمير'],
        [PlayerRankNo.MALIK, 'Malik', 'مالك'],
        [PlayerRankNo.SULTAN_X, 'Sultan X', 'سلطان'],
      ].map(([rank, en, ar]) => ({
        rank,
        displayName: { en, ar },
        rewardId: `reward-${rank}`,
      })),
    ),
  };

  const mockGameData = {
    getGameAndAssetFullDocs: jest.fn().mockImplementation((rewardIds) =>
      Promise.resolve(
        rewardIds.map((_: string, index: number) => ({
          gameData: {},
          assetData: {
            assetName: {
              en: `Rank reward ${index + 1}`,
              ar: `مكافأة الرتبة ${index + 1}`,
            },
            assetType: AssetType.CAR_SKIN,
            assetId: index,
          },
        })),
      ),
    ),
  };

  // The M15 item master's rows (as findActiveByItemCodes serves an id with no
  // database row yet).
  const mockAssetData = {
    findActiveByItemCodes: jest.fn((codes: string[]) =>
      Promise.resolve(
        codes
          .map((code) => catalogItem(code))
          .map((item) => (item ? virtualAssetRow(item) : null))
          .filter(Boolean),
      ),
    ),
  };

  const mockGameSetting = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };

  const mockLocalization = {
    translate: jest.fn(
      (field: { en?: string; ar?: string }, lang: Language) =>
        (lang === Language.ARABIC ? field?.ar : field?.en) ?? field?.en ?? '',
    ),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockGameSetting.getUserLang.mockResolvedValue(Language.ENGLISH);
    mockRepo.findLatestBefore.mockResolvedValue(null);
    mockRankSeasons.seasonIdAt.mockResolvedValue(TEMP_SEASON_ID);
    mockRankSeasons.bySeasonId.mockResolvedValue(seasonView);
    mockConfig.get.mockResolvedValue(RANK_DEFAULTS);
    mockRankConfig.getActive.mockResolvedValue(buildDefaultRankConfigPayload());
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PlayerRankStateService,
        { provide: PlayerRankStateRepository, useValue: mockRepo },
        { provide: RankSeasonService, useValue: mockRankSeasons },
        { provide: RemoteConfigService, useValue: mockConfig },
        { provide: UserService, useValue: mockUser },
        { provide: RedisService, useValue: mockRedis },
        { provide: RankConfigService, useValue: mockRankConfig },
        { provide: PlayerRankService, useValue: mockPlayerRank },
        { provide: GameDataService, useValue: mockGameData },
        { provide: AssetDataService, useValue: mockAssetData },
        { provide: GameSettingService, useValue: mockGameSetting },
        { provide: LocalizationService, useValue: mockLocalization },
      ],
    }).compile();

    service = module.get(PlayerRankStateService);
  });

  it('BF21: ensureForCurrentSeason reads the season_calendar season', async () => {
    mockRankSeasons.seasonIdAt.mockResolvedValueOnce(2);
    const existing = { userId: 'u1', seasonId: 2, rank: PlayerRankNo.SAQR };
    mockRepo.findByUserAndSeason.mockResolvedValueOnce(existing);
    await expect(service.ensureForCurrentSeason('u1')).resolves.toEqual(
      existing,
    );
    expect(mockRepo.findByUserAndSeason).toHaveBeenCalledWith('u1', 2);
  });

  it('BF21 #16: ensureForSeasonAt uses the season the match started in', async () => {
    const startedAt = new Date('2027-01-31T20:59:00.000Z'); // 23:59 Riyadh
    mockRankSeasons.seasonIdAt.mockResolvedValueOnce(1);
    mockRepo.findByUserAndSeason.mockResolvedValueOnce({ seasonId: 1 });
    await service.ensureForSeasonAt('u1', startedAt);
    expect(mockRankSeasons.seasonIdAt).toHaveBeenCalledWith(startedAt);
    expect(mockRepo.findByUserAndSeason).toHaveBeenCalledWith('u1', 1);
  });

  it('BF21 #21/#22: a new season row is the soft reset of the latest earlier row', async () => {
    // The soft reset reads the live ladder (Maulik §103 #1): the GDD one here.
    mockRankConfig.getActive.mockResolvedValue(buildGddRankConfigPayload());
    mockRepo.findByUserAndSeason.mockResolvedValueOnce(null);
    mockRepo.findLatestBefore.mockResolvedValueOnce({
      seasonId: 1,
      rank: PlayerRankNo.FURSAN,
      peakRankThisSeason: PlayerRankNo.MALIK,
    });
    mockRepo.create.mockImplementationOnce((row) =>
      Promise.resolve({ toObject: () => row }),
    );

    const row = await service.ensureForUser('u1', 2);
    expect(mockUser.findLeanById).not.toHaveBeenCalled();
    expect(mockRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u1',
        seasonId: 2,
        rank: PlayerRankNo.FURSAN,
        subTier: RankSubTier.III,
        rankXp: 565, // MROUND(562.5, 5), not 563
        placementRemaining: 0,
        peakRankThisSeason: PlayerRankNo.FURSAN,
        seasonEndReveal: {
          fromSeasonId: 1,
          endRank: PlayerRankNo.MALIK,
          shownAt: null,
        },
      }),
    );
    expect(row.rankXp).toBe(565);
  });

  it('BF21: updateState on an ended season re-lands the next season (no User.rank sync)', async () => {
    mockRankConfig.getActive.mockResolvedValue(buildGddRankConfigPayload());
    mockRankSeasons.seasonIdAt.mockResolvedValue(2);
    const shownAt = new Date('2027-02-01T08:00:00.000Z');
    mockRepo.findByUserAndSeason
      // updateState: the ended season's row
      .mockResolvedValueOnce({
        seasonId: 1,
        rank: PlayerRankNo.FURSAN,
        peakRankThisSeason: PlayerRankNo.FURSAN,
      })
      // reland: ended row (after the late match) + next row
      .mockResolvedValueOnce({
        seasonId: 1,
        rank: PlayerRankNo.AMEER,
        peakRankThisSeason: PlayerRankNo.AMEER,
      })
      .mockResolvedValueOnce({
        seasonId: 2,
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.II,
        rankXp: 250,
        lastRankedMatchAt: null,
        seasonEndReveal: {
          fromSeasonId: 1,
          endRank: PlayerRankNo.FURSAN,
          shownAt,
        },
      });
    mockRepo.updateByUserAndSeason
      .mockResolvedValueOnce({ seasonId: 1, rank: PlayerRankNo.AMEER })
      .mockResolvedValueOnce({ seasonId: 2, rank: PlayerRankNo.SAQR });
    mockUser.findLeanById.mockResolvedValue({ rank: PlayerRankNo.SAQR });

    await service.updateState('u1', { rank: PlayerRankNo.AMEER }, 1);

    expect(mockRepo.updateByUserAndSeason).toHaveBeenLastCalledWith(
      'u1',
      2,
      expect.objectContaining({
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.III,
        rankXp: 375,
        seasonEndReveal: {
          fromSeasonId: 1,
          endRank: PlayerRankNo.AMEER,
          shownAt,
        },
      }),
    );
    // Display rank follows the re-landed current row, never the ended one.
    expect(mockUser.updateById).not.toHaveBeenCalledWith('u1', {
      rank: PlayerRankNo.AMEER,
    });
  });

  it('BF21: no re-land once the next season has a ranked match', async () => {
    mockRepo.findByUserAndSeason
      .mockResolvedValueOnce({ seasonId: 1, rank: PlayerRankNo.AMEER })
      .mockResolvedValueOnce({
        seasonId: 2,
        rank: PlayerRankNo.SAQR,
        lastRankedMatchAt: new Date(),
      });
    await expect(service.relandAfterLateMatch('u1', 1)).resolves.toBeNull();
    expect(mockRepo.updateByUserAndSeason).not.toHaveBeenCalled();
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

  it('getMyClientView returns season, cumulative player XP, ranks, and rewards', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValue({
      seasonId: TEMP_SEASON_ID,
      rank: PlayerRankNo.SAQR,
      subTier: RankSubTier.II,
      rankXp: 120,
      demotionShieldActive: true,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SAQR,
      lastRankedMatchAt: null,
      placementRemaining: 0,
    });

    const view = await service.getMyClientView('u1');
    expect(view).toEqual({
      season: {
        seasonId: TEMP_SEASON_ID,
        name: 'Season I (Temp)',
        totalWeeks: 8,
        startDate: new Date('2026-01-01T00:00:00.000Z'),
        endDate: new Date('2099-12-31T23:59:59.000Z'),
      },
      player: {
        rank: PlayerRankNo.SAQR,
        subTier: RankSubTier.II,
        rankXp: 120,
        cumulativeRankXp: 620,
        demotionShieldActive: true,
      },
      ranks: expect.arrayContaining([
        expect.objectContaining({
          rank: PlayerRankNo.SALIK,
          cumulativeXpRequired: 0,
          status: 'claimed',
        }),
        expect.objectContaining({
          rank: PlayerRankNo.SAQR,
          cumulativeXpRequired: 300,
          status: 'claimed',
          subTierMarkers: [
            { subTier: 'I' },
            { subTier: 'II' },
            { subTier: 'III' },
          ],
        }),
        expect.objectContaining({
          rank: PlayerRankNo.FURSAN,
          cumulativeXpRequired: 900,
          status: 'locked',
        }),
        expect.objectContaining({
          rank: PlayerRankNo.SULTAN_X,
          cumulativeXpRequired: 4500,
          status: 'locked',
        }),
      ]),
    });
  });

  it('rank rewards are the GDD rank-up items (Ameer: DEC-041 decal)', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValue({
      seasonId: TEMP_SEASON_ID,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 0,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
      placementRemaining: 0,
    });

    const view = await service.getMyClientView('u1');
    const reward = (rank: PlayerRankNo) => {
      const row = view.ranks.find((r) => r.rank === rank)!;
      return [row.assetName, row.assetType, row.assetId];
    };
    expect(reward(PlayerRankNo.SAQR)).toEqual([
      'Saqr Wing Name Frame',
      AssetType.NAME_FRAME,
      1013,
    ]);
    expect(reward(PlayerRankNo.FURSAN)).toEqual([
      'Fursan Crest Plate Deco',
      AssetType.PLATE_DECORATION,
      1010,
    ]);
    expect(reward(PlayerRankNo.AMEER)).toEqual([
      "Ameer's Royal Seal Decal",
      AssetType.DECAL,
      1041,
    ]);
    expect(reward(PlayerRankNo.MALIK)).toEqual([
      'Malik Crown Photo Frame',
      AssetType.PHOTO_FRAME,
      1017,
    ]);
    expect(reward(PlayerRankNo.SULTAN_X)).toEqual([
      '"Sultan X"',
      AssetType.PLAYER_TITLE,
      1013,
    ]);
    expect(mockAssetData.findActiveByItemCodes).toHaveBeenCalledWith([
      'NFR-013',
      'PDC-010',
      'DEC-041',
      'PFR-017',
      'TTL-013',
    ]);
    // Salik has no rank-up item: only its row reads player-rank.rewardId.
    expect(mockGameData.getGameAndAssetFullDocs).toHaveBeenCalledWith([
      `reward-${PlayerRankNo.SALIK}`,
    ]);
    expect(reward(PlayerRankNo.SALIK)[0]).toBe('Rank reward 1');
  });

  it('a rank whose GDD item has no active row keeps its player-rank reward', async () => {
    mockRepo.findByUserAndSeason.mockResolvedValue({
      seasonId: TEMP_SEASON_ID,
      rank: PlayerRankNo.SALIK,
      subTier: RankSubTier.NONE,
      rankXp: 0,
      demotionShieldActive: false,
      duelWinStreak: 0,
      peakRankThisSeason: PlayerRankNo.SALIK,
      lastRankedMatchAt: null,
      placementRemaining: 0,
    });
    mockAssetData.findActiveByItemCodes.mockImplementationOnce(
      (codes: string[]) =>
        Promise.resolve(
          codes
            .filter((code) => code !== 'DEC-041')
            .map((code) => virtualAssetRow(catalogItem(code)!))
            .filter(Boolean),
        ),
    );

    const view = await service.getMyClientView('u1');
    expect(mockGameData.getGameAndAssetFullDocs).toHaveBeenCalledWith([
      `reward-${PlayerRankNo.SALIK}`,
      `reward-${PlayerRankNo.AMEER}`,
    ]);
    expect(
      view.ranks.find((r) => r.rank === PlayerRankNo.AMEER)?.assetName,
    ).toBe('Rank reward 2');
    expect(
      view.ranks.find((r) => r.rank === PlayerRankNo.MALIK)?.assetName,
    ).toBe('Malik Crown Photo Frame');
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
