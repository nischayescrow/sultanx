import { CrewSeasonScoreService } from './crew-season-score.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { PlayerRankNo } from '../user/schemas/user.schema';
import { DEFAULT_RANK_LADDER } from '../rank-config/defaults/default-rank-config';

const CREW_A = '665f0c2a1b2c3d4e5f607182';
const CREW_B = '665f0c2a1b2c3d4e5f607199';
const USER_ME = 'user-me';
const USER_OTHER = 'user-other';

describe('CrewSeasonScoreService', () => {
  const scoreRepo = {
    ensure: jest.fn(),
    deleteByCrewId: jest.fn(),
    findRow: jest.fn(),
    writeStanding: jest.fn(),
    findPage: jest.fn(),
    countListed: jest.fn().mockResolvedValue(0),
    rankOf: jest.fn(),
    listSeasonCrewIds: jest.fn(),
    unfinishedSeasonIds: jest.fn(),
    setFinalPlace: jest.fn(),
    finishSeason: jest.fn(),
  };
  const sources = {
    rankPositions: jest.fn(),
    rankedMatchCounts: jest.fn(),
    testAccountIds: jest.fn().mockResolvedValue(new Set<string>()),
  };
  const findActive = jest.fn();
  const findBySeasonId = jest.fn();
  /** Like RankSeasonService (BF21: crew seasons follow season_calendar). */
  const seasonService = {
    findActive,
    findBySeasonId,
    seasonAt: jest.fn(
      async () => ((await findActive()) as { data: unknown[] }).data[0] ?? null,
    ),
    bySeasonId: jest.fn(async (id: number) => {
      const { data } = (await findBySeasonId(id)) as {
        data: { endDate: Date };
      };
      return {
        ...data,
        endsAt: new Date(new Date(data.endDate).getTime() + 1),
      };
    }),
  };
  const crewMemberService = {
    findCrewIdByUserId: jest.fn(),
    findByUserIds: jest.fn(),
    listMemberUserIds: jest.fn(),
  };
  const crewService = {
    findCardsByIds: jest.fn(),
    grantSeasonTiers: jest.fn(),
    addTopStamp: jest.fn(),
  };
  const userService = {
    getUsersWithEqpInventory: jest.fn(),
    findIdentityByIds: jest.fn(),
  };
  const gameSettingService = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };
  const crewConfigService = {
    getActive: jest.fn().mockResolvedValue({ maxMembers: 30 }),
  };
  const localizationService = {
    translate: jest.fn().mockReturnValue('Season I'),
  };
  const crewRules = {
    score: { min_member_matches: 5 },
    tier_thresholds: [500, 1500, 3000, 5000, 7500],
    seasons: [],
  };
  const config = { get: jest.fn().mockResolvedValue(crewRules) };
  const rankConfig = {
    getActive: jest.fn().mockResolvedValue({ ladder: DEFAULT_RANK_LADDER }),
  };
  const redis = {
    tryLock: jest.fn().mockResolvedValue(true),
    unlock: jest.fn(),
  };
  const refreshScheduler = {
    enqueue: jest.fn().mockResolvedValue(true),
    setHandler: jest.fn(),
  };

  const service = new CrewSeasonScoreService(
    scoreRepo as never,
    sources as never,
    seasonService as never,
    crewMemberService as never,
    crewService as never,
    userService as never,
    gameSettingService as never,
    crewConfigService as never,
    localizationService as never,
    config as never,
    rankConfig as never,
    redis as never,
    refreshScheduler as never,
  );

  const season = {
    seasonId: 1,
    name: { en: 'Season I', ar: 'الموسم الأول' },
    startDate: new Date('2026-09-01T00:00:00.000Z'),
    endDate: new Date('2026-10-23T16:00:00.000Z'),
  };

  const oasis = {
    id: CREW_A,
    name: 'Oasis Riders',
    tag: 'OASR',
    emblemId: 2,
    memberCount: 27,
  };
  const desert = {
    id: CREW_B,
    name: 'Desert Kings',
    tag: 'OKN0',
    emblemId: 4,
    memberCount: 18,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    gameSettingService.getUserLang.mockResolvedValue(Language.ENGLISH);
    crewConfigService.getActive.mockResolvedValue({ maxMembers: 30 });
    localizationService.translate.mockReturnValue('Season I');
    config.get.mockResolvedValue(crewRules);
    rankConfig.getActive.mockResolvedValue({ ladder: DEFAULT_RANK_LADDER });
    redis.tryLock.mockResolvedValue(true);
    refreshScheduler.enqueue.mockResolvedValue(true);
    scoreRepo.countListed.mockResolvedValue(0);
  });

  describe('leaderboard', () => {
    it('returns listed crews in order, marks the caller crew, and counts ranked crews (score on own row only, PRG-22)', async () => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
      crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_B);
      scoreRepo.findPage.mockResolvedValue([
        { crewId: CREW_A, score: 49550 },
        { crewId: CREW_B, score: 48210 },
      ]);
      scoreRepo.countListed.mockResolvedValue(2);
      crewService.findCardsByIds.mockResolvedValue([oasis, desert]);

      const result = await service.getLeaderboard(USER_ME, 50, 0);

      expect(scoreRepo.findPage).toHaveBeenCalledWith(1, 0, 50);
      expect(result.data.season).toEqual({
        seasonId: 1,
        name: 'Season I',
        endDate: '2026-10-23T16:00:00.000Z',
      });
      expect(result.data.maxMembers).toBe(30);
      expect(result.data.rankedCrews).toBe(2);
      expect(result.data.rows).toEqual([
        {
          id: CREW_A,
          name: 'Oasis Riders',
          isMine: false,
          rank: 1,
          tag: 'OASR',
          emblemId: 2,
          memberCount: 27,
        },
        {
          id: CREW_B,
          name: 'Desert Kings',
          isMine: true,
          rank: 2,
          score: 48210,
          tag: 'OKN0',
          emblemId: 4,
          memberCount: 18,
        },
      ]);
    });

    it('other crews carry no score key at all (PRG-22, Crew #1)', async () => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      scoreRepo.findPage.mockResolvedValue([
        { crewId: CREW_A, score: 49550 },
        { crewId: CREW_B, score: 48210 },
      ]);
      scoreRepo.countListed.mockResolvedValue(2);
      crewService.findCardsByIds.mockResolvedValue([oasis, desert]);

      const result = await service.getLeaderboard(USER_ME, 50, 0);

      for (const row of result.data.rows) {
        expect(row).not.toHaveProperty('score');
      }
    });

    it('reads the current rank season (BF21: season_calendar)', async () => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      scoreRepo.findPage.mockResolvedValue([]);
      crewService.findCardsByIds.mockResolvedValue([]);

      await service.getLeaderboard(USER_ME);

      expect(seasonService.seasonAt).toHaveBeenCalled();
      expect(scoreRepo.findPage).toHaveBeenCalledWith(1, 0, 50);
    });
  });

  describe('recompute (Crew System R11)', () => {
    beforeEach(() => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
      scoreRepo.writeStanding.mockImplementation(
        (
          _crewId: string,
          _seasonId: number,
          result: { score: number },
          tier: number,
        ) => Promise.resolve({ score: result.score, tiersEarned: tier }),
      );
    });

    it('scores the average season RXP of qualified members and grants Tiers', async () => {
      crewMemberService.listMemberUserIds.mockResolvedValue([
        'a',
        'b',
        'c',
        'd',
      ]);
      sources.rankPositions.mockResolvedValue(
        new Map([
          ['a', { rank: PlayerRankNo.FURSAN, subTier: 1, rankXp: 0 }],
          ['b', { rank: PlayerRankNo.SAQR, subTier: 2, rankXp: 100 }],
          ['c', { rank: PlayerRankNo.SAQR, subTier: 1, rankXp: 0 }],
          ['d', { rank: PlayerRankNo.MALIK, subTier: 1, rankXp: 0 }],
        ]),
      );
      sources.rankedMatchCounts.mockResolvedValue(
        new Map([
          ['a', 5],
          ['b', 8],
          ['c', 6],
          ['d', 4],
        ]),
      );

      await service.recompute(CREW_A);

      // a 1,700 + b 800 + c 200 = 2,700 / 3 = 900; d has 4 matches.
      expect(scoreRepo.writeStanding).toHaveBeenCalledWith(
        CREW_A,
        1,
        expect.objectContaining({
          score: 900,
          qualifiedCount: 3,
          listed: true,
        }),
        1,
        expect.any(Date),
      );
      expect(crewService.grantSeasonTiers).toHaveBeenCalledWith(CREW_A, 1, 1);
    });

    it('M26d: a test account member never scores for the crew', async () => {
      crewMemberService.listMemberUserIds.mockResolvedValue([
        'a',
        'b',
        'c',
        'q',
      ]);
      sources.testAccountIds.mockResolvedValueOnce(new Set(['q']));
      sources.rankPositions.mockResolvedValue(
        new Map([
          ['a', { rank: PlayerRankNo.FURSAN, subTier: 1, rankXp: 0 }],
          ['b', { rank: PlayerRankNo.SAQR, subTier: 2, rankXp: 100 }],
          ['c', { rank: PlayerRankNo.SAQR, subTier: 1, rankXp: 0 }],
        ]),
      );
      sources.rankedMatchCounts.mockResolvedValue(
        new Map([
          ['a', 5],
          ['b', 8],
          ['c', 6],
        ]),
      );

      await service.recompute(CREW_A);

      expect(sources.rankPositions).toHaveBeenCalledWith(['a', 'b', 'c'], 1);
      expect(scoreRepo.writeStanding).toHaveBeenCalledWith(
        CREW_A,
        1,
        expect.objectContaining({
          score: 900,
          qualifiedCount: 3,
          listed: true,
        }),
        1,
        expect.any(Date),
      );
    });

    it('M26d (Leaderboards #34): a crew whose qualified members are all test accounts is not listed', async () => {
      crewMemberService.listMemberUserIds.mockResolvedValue(['q1', 'q2', 'q3']);
      sources.testAccountIds.mockResolvedValueOnce(new Set(['q1', 'q2', 'q3']));
      sources.rankPositions.mockResolvedValue(new Map());
      sources.rankedMatchCounts.mockResolvedValue(new Map());

      await service.recompute(CREW_A);

      expect(sources.rankPositions).toHaveBeenCalledWith([], 1);
      expect(scoreRepo.writeStanding).toHaveBeenCalledWith(
        CREW_A,
        1,
        expect.objectContaining({ score: 0, qualifiedCount: 0, listed: false }),
        0,
        expect.any(Date),
      );
      expect(crewService.grantSeasonTiers).not.toHaveBeenCalled();
    });

    it('stores an unlisted 0 and grants nothing below 3 qualified members', async () => {
      crewMemberService.listMemberUserIds.mockResolvedValue(['a', 'b']);
      sources.rankPositions.mockResolvedValue(
        new Map([
          ['a', { rank: PlayerRankNo.SULTAN_X, subTier: 1, rankXp: 0 }],
          ['b', { rank: PlayerRankNo.SULTAN_X, subTier: 1, rankXp: 0 }],
        ]),
      );
      sources.rankedMatchCounts.mockResolvedValue(
        new Map([
          ['a', 30],
          ['b', 30],
        ]),
      );

      await service.recompute(CREW_A);

      expect(scoreRepo.writeStanding).toHaveBeenCalledWith(
        CREW_A,
        1,
        expect.objectContaining({ score: 0, qualifiedCount: 2, listed: false }),
        0,
        expect.any(Date),
      );
      expect(crewService.grantSeasonTiers).not.toHaveBeenCalled();
    });

    it('does nothing without an active season', async () => {
      seasonService.findActive.mockResolvedValue({ data: [] });

      await expect(service.recompute(CREW_A)).resolves.toBeNull();
      expect(scoreRepo.writeStanding).not.toHaveBeenCalled();
    });

    it('queues a refresh of the member crew after a ranked match (no inline recompute), and skips a player with no crew', async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValueOnce(CREW_A);

      await service.addMatchRankXp(USER_ME, 40);
      expect(refreshScheduler.enqueue).toHaveBeenCalledWith(CREW_A);
      expect(scoreRepo.writeStanding).not.toHaveBeenCalled();

      crewMemberService.findCrewIdByUserId.mockResolvedValueOnce(null);
      await service.addMatchRankXp(USER_OTHER);
      expect(refreshScheduler.enqueue).toHaveBeenCalledTimes(1);
    });

    it('recomputes inline when the refresh could not be queued', async () => {
      crewMemberService.listMemberUserIds.mockResolvedValue([]);
      sources.rankPositions.mockResolvedValue(new Map());
      sources.rankedMatchCounts.mockResolvedValue(new Map());
      crewMemberService.findCrewIdByUserId.mockResolvedValueOnce(CREW_A);
      refreshScheduler.enqueue.mockResolvedValueOnce(false);

      await service.addMatchRankXp(USER_ME);
      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(1);
    });

    it('queued refresh: recomputes a crew with members, skips a disbanded one, and throws for a retry', async () => {
      sources.rankPositions.mockResolvedValue(new Map());
      sources.rankedMatchCounts.mockResolvedValue(new Map());
      scoreRepo.writeStanding.mockResolvedValue({ score: 0, tiersEarned: 0 });

      crewMemberService.listMemberUserIds.mockResolvedValue([USER_ME]);
      await service.refreshQueued(CREW_A);
      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(1);

      crewMemberService.listMemberUserIds.mockResolvedValue([]);
      await service.refreshQueued(CREW_B);
      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(1);

      crewMemberService.listMemberUserIds.mockRejectedValue(new Error('db'));
      await expect(service.refreshQueued(CREW_A)).rejects.toThrow('db');
    });

    it('wires the queue worker to the queued refresh', () => {
      service.onModuleInit();
      expect(refreshScheduler.setHandler).toHaveBeenCalledWith(
        expect.any(Function),
      );
    });

    it('never throws from a roster refresh', async () => {
      crewMemberService.listMemberUserIds.mockRejectedValue(new Error('db'));

      await expect(service.refreshQuietly(CREW_A)).resolves.toBeUndefined();
    });
  });

  describe('crew season summary', () => {
    const freshRow = {
      crewId: CREW_B,
      score: 48210,
      listed: true,
      qualifiedCount: 4,
      tiersEarned: 5,
      computedAt: new Date(),
      contributors: [
        { userId: USER_ME, score: 9840, matches: 12, qualified: true },
        { userId: USER_OTHER, score: 8215, matches: 7, qualified: true },
        { userId: 'user-new', score: 99999, matches: 2, qualified: false },
      ],
    };

    beforeEach(() => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
    });

    it('returns place, gap, crew above, standing and top qualified contributors', async () => {
      scoreRepo.findRow.mockResolvedValue(freshRow);
      scoreRepo.countListed.mockResolvedValue(42);
      crewService.findCardsByIds.mockResolvedValue([oasis]);
      scoreRepo.rankOf.mockResolvedValue({
        score: 48210,
        rank: 7,
        aboveScore: 49550,
        aboveCrewId: CREW_A,
      });
      userService.findIdentityByIds.mockResolvedValue([
        { userId: USER_ME, playerId: 'PLR1001' },
        { userId: USER_OTHER, playerId: 'PLR1002' },
      ]);
      userService.getUsersWithEqpInventory.mockResolvedValue([
        {
          id: 'PLR1001',
          first_name: 'Nischay',
          avatar_id: 3,
          equipped_avatarFrame: 2,
          equipped_nameFrame: 1,
          equipped_title: { 12: 'Al-Amir' },
        },
        {
          id: 'PLR1002',
          first_name: 'Aisha Al Ketbi',
          avatar_id: 5,
          equipped_avatarFrame: 0,
          equipped_nameFrame: 0,
          equipped_title: { 20: 'No Title' },
        },
      ]);
      crewMemberService.findByUserIds.mockResolvedValue([
        { userId: USER_ME, role: CrewRole.LEADER },
        { userId: USER_OTHER, role: CrewRole.MEMBER },
      ]);

      const result = await service.getCrewSeasonSummary(USER_ME, CREW_B);

      expect(scoreRepo.writeStanding).not.toHaveBeenCalled();
      expect(result.rank).toBe(7);
      expect(result.score).toBe(48210);
      expect(result.gapToAbove).toBe(1340);
      // Another crew's score is never sent (Ashish 2026-12-03 Crew #1).
      expect(result.above).toEqual({
        rank: 6,
        name: 'Oasis Riders',
        tag: 'OASR',
      });
      expect(result.standing).toMatchObject({
        listed: true,
        qualifiedCount: 4,
        minQualifiedMembers: 3,
        minMemberMatches: 5,
        rankedCrews: 42,
        tierReached: 5,
        nextTierScore: null,
      });
      expect(result.memberSeason.get('user-new')).toEqual({
        rxp: 99999,
        matches: 2,
        qualified: false,
      });
      expect(result.contributors).toEqual([
        {
          rank: 1,
          score: 9840,
          isMe: true,
          id: 'PLR1001',
          first_name: 'Nischay',
          avatar_id: 3,
          equipped_avatarFrame: 2,
          equipped_nameFrame: 1,
          photo_id: 3,
          photo_frame_id: 2,
          name_frame_id: 1,
          equipped_title: 12,
          role: 'Leader',
        },
        {
          rank: 2,
          score: 8215,
          isMe: false,
          id: 'PLR1002',
          first_name: 'Aisha Al Ketbi',
          avatar_id: 5,
          equipped_avatarFrame: 0,
          equipped_nameFrame: 0,
          photo_id: 5,
          photo_frame_id: 0,
          name_frame_id: 0,
          equipped_title: 20,
          role: 'Member',
        },
      ]);
    });

    it('returns a null rank and no crew above for an unlisted crew', async () => {
      scoreRepo.findRow.mockResolvedValue({
        ...freshRow,
        score: 0,
        listed: false,
        qualifiedCount: 2,
        tiersEarned: 0,
        contributors: [],
      });
      scoreRepo.rankOf.mockResolvedValue(null);
      userService.findIdentityByIds.mockResolvedValue([]);
      userService.getUsersWithEqpInventory.mockResolvedValue([]);
      crewMemberService.findByUserIds.mockResolvedValue([]);

      const result = await service.getCrewSeasonSummary(USER_ME, CREW_A);

      expect(result.rank).toBeNull();
      expect(result.above).toBeNull();
      expect(result.gapToAbove).toBe(0);
      expect(result.standing).toMatchObject({
        listed: false,
        qualifiedCount: 2,
        nextTierScore: 500,
      });
    });

    it('returns an empty summary without an active season', async () => {
      seasonService.findActive.mockResolvedValue({ data: [] });

      const result = await service.getCrewSeasonSummary(USER_ME, CREW_B);

      expect(result).toMatchObject({
        rank: null,
        score: 0,
        gapToAbove: 0,
        above: null,
        contributors: [],
      });
      expect(result.standing.season).toBeNull();
      expect(scoreRepo.findRow).not.toHaveBeenCalled();
    });
  });

  describe('season end (Crew System R15)', () => {
    beforeEach(() => {
      seasonService.findBySeasonId.mockResolvedValue({ data: season });
      crewMemberService.listMemberUserIds.mockResolvedValue([]);
      sources.rankPositions.mockResolvedValue(new Map());
      sources.rankedMatchCounts.mockResolvedValue(new Map());
      scoreRepo.writeStanding.mockResolvedValue({ score: 0, tiersEarned: 0 });
    });

    it('recomputes every crew, stamps the Top 10 in order, and finishes the season', async () => {
      scoreRepo.listSeasonCrewIds
        .mockResolvedValueOnce([
          { id: 'row-1', crewId: CREW_A },
          { id: 'row-2', crewId: CREW_B },
        ])
        .mockResolvedValueOnce([]);
      scoreRepo.findPage.mockResolvedValue([
        { crewId: CREW_B, score: 900 },
        { crewId: CREW_A, score: 800 },
      ]);
      const at = new Date('2026-10-24T00:00:00.000Z');

      const result = await service.runSeasonEnd(1, at);

      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(2);
      expect(scoreRepo.findPage).toHaveBeenCalledWith(1, 0, 10);
      expect(crewService.addTopStamp).toHaveBeenNthCalledWith(1, CREW_B, 1, 1);
      expect(crewService.addTopStamp).toHaveBeenNthCalledWith(2, CREW_A, 1, 2);
      expect(scoreRepo.finishSeason).toHaveBeenCalledWith(1, at);
      expect(redis.unlock).toHaveBeenCalled();
      expect(result).toEqual({ seasonId: 1, status: 'done', stamped: 2 });
    });

    it('waits for a season that has not ended', async () => {
      const result = await service.runSeasonEnd(
        1,
        new Date('2026-10-20T00:00:00.000Z'),
      );

      expect(result).toEqual({ seasonId: 1, status: 'not_ended' });
      expect(redis.tryLock).not.toHaveBeenCalled();
    });

    it('skips when another run holds the lock', async () => {
      redis.tryLock.mockResolvedValue(false);

      const result = await service.runSeasonEnd(
        1,
        new Date('2026-10-24T00:00:00.000Z'),
      );

      expect(result).toEqual({ seasonId: 1, status: 'busy' });
      expect(scoreRepo.finishSeason).not.toHaveBeenCalled();
    });
  });

  describe('listed backfill (M11 deploy)', () => {
    beforeEach(() => {
      seasonService.findActive.mockResolvedValue({ data: [season] });
      crewMemberService.listMemberUserIds.mockResolvedValue([]);
      sources.rankPositions.mockResolvedValue(new Map());
      sources.rankedMatchCounts.mockResolvedValue(new Map());
      scoreRepo.writeStanding.mockResolvedValue({ score: 0, tiersEarned: 0 });
    });

    it('recomputes only active-season rows without `listed`, page by page', async () => {
      scoreRepo.listSeasonCrewIds
        .mockResolvedValueOnce([
          { id: 'row-1', crewId: CREW_A },
          { id: 'row-2', crewId: CREW_B },
        ])
        .mockResolvedValueOnce([]);

      await expect(service.backfillListed()).resolves.toBe(2);

      expect(scoreRepo.listSeasonCrewIds).toHaveBeenNthCalledWith(
        1,
        1,
        undefined,
        200,
        { withoutListed: true },
      );
      expect(scoreRepo.listSeasonCrewIds).toHaveBeenNthCalledWith(
        2,
        1,
        'row-2',
        200,
        { withoutListed: true },
      );
      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(2);
      expect(redis.unlock).toHaveBeenCalled();
    });

    it('one crew failing does not stop the rest (retried on the next start)', async () => {
      scoreRepo.listSeasonCrewIds
        .mockResolvedValueOnce([
          { id: 'row-1', crewId: CREW_A },
          { id: 'row-2', crewId: CREW_B },
        ])
        .mockResolvedValueOnce([]);
      scoreRepo.writeStanding.mockRejectedValueOnce(new Error('mongo down'));

      await expect(service.backfillListed()).resolves.toBe(2);
      expect(scoreRepo.writeStanding).toHaveBeenCalledTimes(2);
    });

    it('does nothing when another process holds the lock or no season is active', async () => {
      redis.tryLock.mockResolvedValue(false);
      await expect(service.backfillListed()).resolves.toBe(0);

      seasonService.findActive.mockResolvedValue({ data: [] });
      redis.tryLock.mockResolvedValue(true);
      await expect(service.backfillListed()).resolves.toBe(0);

      expect(scoreRepo.listSeasonCrewIds).not.toHaveBeenCalled();
    });
  });
});
