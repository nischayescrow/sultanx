import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException } from '@nestjs/common';
import { LeaderboardService } from './leaderboard.service';
import { LeaderboardRepository } from './repositories/leaderboard.repository';
import { UserService } from '../user/user.service';
import { GamemodeService } from '../gamemode/gamemode.service';
import { SeasonService } from '../season/season.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { LeaderboardPeriod } from './schemas/leaderboard.schema';
import { RankedMode } from '../rank-config/types/rank-xp.types';

describe('LeaderboardService', () => {
  let service: LeaderboardService;

  const MODE_DD = '507f1f77bcf86cd799439011';
  const MODE_EL = '507f1f77bcf86cd799439012';
  const USER_ID = '507f1f77bcf86cd799439099';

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
      name: { en: 'Season 1' },
      endDate: new Date('2099-12-31'),
    }),
  };

  const mockFriendReq = {
    getAllFriendIds: jest.fn().mockResolvedValue([]),
  };

  const mockUser = {
    findAll: jest.fn().mockResolvedValue([]),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LeaderboardService,
        { provide: LeaderboardRepository, useValue: mockRepo },
        { provide: UserService, useValue: mockUser },
        { provide: GamemodeService, useValue: mockGameMode },
        { provide: SeasonService, useValue: mockSeason },
        { provide: FriendReqService, useValue: mockFriendReq },
      ],
    }).compile();

    service = module.get(LeaderboardService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('createUserLeaderBoards', () => {
    it('creates one doc per ranked mode only', async () => {
      await service.createUserLeaderBoards(USER_ID);

      expect(mockRepo.deleteByUserId).toHaveBeenCalledWith(USER_ID);
      expect(mockRepo.createMany).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ userId: USER_ID, gameMode: MODE_DD }),
          expect.objectContaining({ userId: USER_ID, gameMode: MODE_EL }),
        ]),
      );
      expect(mockRepo.createMany.mock.calls[0][0]).toHaveLength(2);
    });
  });

  describe('applyRankXpDelta', () => {
    it('incs all three period counters by the same delta', async () => {
      await service.applyRankXpDelta(USER_ID, MODE_DD, 40);
      expect(mockRepo.incRankXpDelta).toHaveBeenCalledWith(USER_ID, MODE_DD, 40);

      await service.applyRankXpDelta(USER_ID, MODE_DD, -15);
      expect(mockRepo.incRankXpDelta).toHaveBeenCalledWith(
        USER_ID,
        MODE_DD,
        -15,
      );
    });
  });

  describe('getLeaderboard', () => {
    it('maps TODAY to dailyRankXp rating', async () => {
      mockRepo.getLeaderboardWithUsers.mockResolvedValueOnce({
        data: [
          {
            user_id: 'P1',
            rank: 1,
            first_name: 'A',
            avatar_id: 1,
            equipped_avatarFrame: 0,
            equipped_nameFrame: 0,
            rating: 120,
            status: 1,
          },
        ],
        total: 1,
      });
      mockRepo.getUserRank.mockResolvedValueOnce({
        rank: 1,
        rating: 120,
      });

      const res = await service.getLeaderboard(
        MODE_DD,
        LeaderboardPeriod.TODAY,
        USER_ID,
        true,
      );

      expect(mockRepo.getLeaderboardWithUsers).toHaveBeenCalledWith(
        MODE_DD,
        'dailyRankXp',
        100,
        1,
        undefined,
      );
      expect(res.user).toMatchObject({ position: 1, rating: 120 });
      expect(res.data[0].rating).toBe(120);
    });

    it('requires gameMode', async () => {
      await expect(
        service.getLeaderboard('', LeaderboardPeriod.TODAY, USER_ID),
      ).rejects.toBeInstanceOf(BadRequestException);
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
