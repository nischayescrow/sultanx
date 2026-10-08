import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { SeasonService } from '../season/season.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import {
  assignCompetitionRanks,
  LeaderboardPeriod,
} from './schemas/leaderboard.schema';
import { RankedMode } from '../rank-config/types/rank-xp.types';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('LeaderboardService', () => {
  let service: LeaderboardService;

  const MODE_DD = '507f1f77bcf86cd799439011';
  const MODE_EL = '507f1f77bcf86cd799439012';
  const USER_A = '507f1f77bcf86cd7994390a1';
  const USER_B = '507f1f77bcf86cd7994390a2';
  const USER_C = '507f1f77bcf86cd7994390a3';

  const mockRepo = {
    findByUserIdAndMode: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    createMany: jest.fn(),
    deleteByUserId: jest.fn(),
    deleteAll: jest.fn(),
    incRankXpDelta: jest.fn(),
    getLeaderboardWithUsers: jest.fn(),
    getUserRank: jest.fn(),
    resetDailyBoards: jest.fn(),
    resetWeeklyBoards: jest.fn(),
    resetSeasonBoards: jest.fn(),
    applySimulatedRankXp: jest.fn(),
    setPreviousPositionIfUnset: jest.fn(),
    setEligibleByUserId: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  const mockGameMode = {
    getIdsByIdentities: jest.fn().mockResolvedValue(
      new Map([
        [RankedMode.DRIFT_DUEL, MODE_DD],
        [RankedMode.ELIMINATION, MODE_EL],
      ]),
    ),
  };

  const mockSeason = {
    requireActiveSeason: jest.fn().mockResolvedValue({
      seasonId: 1,
      name: { en: 'Season 1', ar: 'الموسم 1' },
      endDate: new Date('2099-12-31'),
    }),
  };

  const mockFriendReq = {
    getAllFriendIds: jest.fn().mockResolvedValue([]),
  };

  const mockUser = {
    findAll: jest.fn().mockResolvedValue([]),
  };

  const mockGameSetting = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };

  const mockLocalization = {
    translate: jest.fn(
      (field: { en?: string; ar?: string }, lang: Language) =>
        (lang === Language.ARABIC ? field?.ar : field?.en) ?? field?.en ?? '',
    ),
    translateByI18: jest.fn((key: string) => {
      const map: Record<string, string> = {
        'common.LeaderboardRecordCreatedSuccessfully':
          'Leaderboard Record created successfully',
        'common.LeaderboardRecordUpdatedSuccessfully':
          'Leaderboard Record updated successfully',
        'common.LeaderboardRecordDeletedSuccessfully':
          'Leaderboard Record deleted successfully',
      };
      return map[key] ?? key;
    }),
  };

  const multiUserRows = [
    {
      user_id: 'P_A',
      rank: 1,
      first_name: 'Alice',
      avatar_id: 1,
      equipped_avatarFrame: 0,
      equipped_nameFrame: 0,
      rating: 200,
      status: 1,
    },
    {
      user_id: 'P_B',
      rank: 2,
      first_name: 'Bob',
      avatar_id: 2,
      equipped_avatarFrame: 0,
      equipped_nameFrame: 0,
      rating: 50,
      status: 1,
    },
    {
      user_id: 'P_C',
      rank: 3,
      first_name: 'Cara',
      avatar_id: 3,
      equipped_avatarFrame: 0,
      equipped_nameFrame: 0,
      rating: -10,
      status: 1,
    },
  ];

  beforeEach(async () => {
    jest.clearAllMocks();
    mockGameSetting.getUserLang.mockResolvedValue(Language.ENGLISH);
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeaderboardService,
        { provide: LeaderboardRepository, useValue: mockRepo },
        { provide: UserService, useValue: mockUser },
        { provide: GamemodeService, useValue: mockGameMode },
        { provide: SeasonService, useValue: mockSeason },
        { provide: FriendReqService, useValue: mockFriendReq },
        { provide: GameSettingService, useValue: mockGameSetting },
        { provide: LocalizationService, useValue: mockLocalization },
      ],
    }).compile();

    service = module.get(LeaderboardService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createUserLeaderBoards', () => {
    it('creates one doc per ranked mode only', async () => {
      await service.createUserLeaderBoards(USER_A);

      expect(mockRepo.deleteByUserId).toHaveBeenCalledWith(USER_A);
      expect(mockRepo.createMany).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ userId: USER_A, gameMode: MODE_DD }),
          expect.objectContaining({ userId: USER_A, gameMode: MODE_EL }),
        ]),
      );
      expect(mockRepo.createMany.mock.calls[0][0]).toHaveLength(2);
    });
  });

  describe('applyRankXpDelta', () => {
    it('incs all three period counters by the same delta', async () => {
      await service.applyRankXpDelta(USER_A, MODE_DD, 40);
      expect(mockRepo.incRankXpDelta).toHaveBeenCalledWith(USER_A, MODE_DD, 40);

      await service.applyRankXpDelta(USER_A, MODE_DD, -15);
      expect(mockRepo.incRankXpDelta).toHaveBeenCalledWith(
        USER_A,
        MODE_DD,
        -15,
      );
    });
  });

  describe('getLeaderboard — input matrix', () => {
    beforeEach(() => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValue({
        data: multiUserRows,
        total: 3,
      });
      mockRepo.getUserRank.mockResolvedValue({ rank: 2, rating: 50 });
    });

    it.each([
      [LeaderboardPeriod.TODAY, 'dailyRankXp'],
      [LeaderboardPeriod.WEEKLY, 'weeklyRankXp'],
      [LeaderboardPeriod.SEASON, 'seasonRankXp'],
    ] as const)(
      'period=%s sorts by %s (global)',
      async (period, sortField) => {
        const res = await service.getLeaderboard(
          MODE_DD,
          period,
          USER_B,
          true,
        );

        expect(mockRepo.getLeaderboardWithUsers).toHaveBeenCalledWith(
          MODE_DD,
          sortField,
          100,
          1,
          undefined,
        );
        expect(mockFriendReq.getAllFriendIds).not.toHaveBeenCalled();
        expect(res.data).toHaveLength(3);
        expect(res.data.map((r) => r.playerId)).toEqual(['P_A', 'P_B', 'P_C']);
        expect(res.data.map((r) => r.rating)).toEqual([200, 50, -10]);
        expect(res.user).toMatchObject({
          position: 2,
          rating: 50,
          position_change: '0',
        });
        expect(mockRepo.getUserRank).toHaveBeenCalledWith(
          USER_B,
          MODE_DD,
          sortField,
          undefined,
          'global',
        );
        expect(mockRepo.setPreviousPositionIfUnset).toHaveBeenCalledWith(
          USER_B,
          MODE_DD,
          sortField,
          'global',
          2,
        );
        expect(res.season).toMatchObject({
          name: 'Season 1',
          endsAt: expect.any(String),
        });
        expect(res.season).not.toHaveProperty('seasonGlobalRank');
      },
    );

    it.each([
      LeaderboardPeriod.TODAY,
      LeaderboardPeriod.WEEKLY,
      LeaderboardPeriod.SEASON,
    ])('period=%s friends scope passes self+friends ids', async (period) => {
      mockFriendReq.getAllFriendIds.mockResolvedValueOnce([USER_A, USER_C]);

      await service.getLeaderboard(MODE_EL, period, USER_B, false);

      expect(mockFriendReq.getAllFriendIds).toHaveBeenCalledWith(USER_B);
      expect(mockRepo.getLeaderboardWithUsers).toHaveBeenCalledWith(
        MODE_EL,
        expect.any(String),
        100,
        1,
        expect.arrayContaining([USER_B, USER_A, USER_C]),
      );
      expect(mockRepo.getUserRank).toHaveBeenCalledWith(
        USER_B,
        MODE_EL,
        expect.any(String),
        expect.arrayContaining([USER_B, USER_A, USER_C]),
        'friends',
      );
    });

    it('requires gameMode', async () => {
      await expect(
        service.getLeaderboard('', LeaderboardPeriod.TODAY, USER_A),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects invalid period enum value', async () => {
      await expect(
        service.getLeaderboard(MODE_DD, 99 as LeaderboardPeriod, USER_A),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('getLeaderboard — multi-user / edge cases', () => {
    it('returns full ordered table for multiple users', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: multiUserRows,
        total: 3,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({ rank: 1, rating: 200 });

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.SEASON,
        USER_A,
        true,
      );

      expect(res.data).toHaveLength(3);
      expect(res.data[0]).toMatchObject({
        playerId: 'P_A',
        position: 1,
        rating: 200,
      });
      expect(res.data[2]).toMatchObject({
        playerId: 'P_C',
        position: 3,
        rating: -10,
      });
      expect(res.user).toEqual({
        position: 1,
        rating: 200,
        position_change: '0',
      });
    });

    it('returns empty data with viewer rank when board list empty', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [],
        total: 0,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({ rank: 1, rating: 0 });

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.TODAY,
        USER_A,
        true,
      );

      expect(res.data).toEqual([]);
      expect(res.user).toMatchObject({ position: 1, rating: 0 });
    });

    it('returns empty user object when viewer has no board (empty table)', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [],
        total: 0,
      });
      mockRepo.getUserRank.mockRejectedValueOnce(
        new NotFoundException('Leaderboard do not found!'),
      );

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.TODAY,
        USER_A,
        true,
      );

      expect(res.data).toEqual([]);
      expect(res.user).toEqual({});
    });

    it('does not fail whole response when table has rows but viewer has no board', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: multiUserRows,
        total: 3,
      });
      mockRepo.getUserRank.mockRejectedValueOnce(
        new NotFoundException('Leaderboard do not found!'),
      );

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.WEEKLY,
        USER_A,
        true,
      );

      expect(res.data).toHaveLength(3);
      expect(res.user).toEqual({});
    });

    it('friends with no friends still scopes to self only', async () => {
      mockFriendReq.getAllFriendIds.mockResolvedValueOnce([]);
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [multiUserRows[1]],
        total: 1,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({ rank: 1, rating: 50 });

      await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.TODAY,
        USER_B,
        false,
      );

      expect(mockRepo.getLeaderboardWithUsers).toHaveBeenCalledWith(
        MODE_DD,
        'dailyRankXp',
        100,
        1,
        [USER_B],
      );
    });

    it('sends a positive position_change when the player moved up', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [],
        total: 0,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({
        rank: 5,
        rating: 80,
        previousPosition: 8,
      });

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.WEEKLY,
        USER_A,
        false,
      );

      expect(res.user).toEqual({
        position: 5,
        rating: 80,
        position_change: '3',
      });
      expect(mockRepo.setPreviousPositionIfUnset).not.toHaveBeenCalled();
    });

    it('sends a negative position_change when the player moved down', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [],
        total: 0,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({
        rank: 7,
        rating: 10,
        previousPosition: 4,
      });

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.SEASON,
        USER_A,
        true,
      );

      expect(res.user).toEqual({
        position: 7,
        rating: 10,
        position_change: '-3',
      });
    });
  });

  describe('assignCompetitionRanks', () => {
    it('gives the same position to equal Rank XP and skips the next rank', () => {
      const ranked = assignCompetitionRanks([
        { rating: 100 },
        { rating: 100 },
        { rating: 90 },
      ]);

      expect(ranked.map((row) => row.rank)).toEqual([1, 1, 3]);
    });
  });

  describe('resetAllLeaderboards', () => {
    it('resets daily / weekly / season via repo', async () => {
      await service.resetAllLeaderboards(LeaderboardPeriod.TODAY);
      expect(mockRepo.resetDailyBoards).toHaveBeenCalled();

      await service.resetAllLeaderboards(LeaderboardPeriod.WEEKLY);
      expect(mockRepo.resetWeeklyBoards).toHaveBeenCalled();

      await service.resetAllLeaderboards(LeaderboardPeriod.SEASON);
      expect(mockRepo.resetSeasonBoards).toHaveBeenCalled();
    });
  });
});
