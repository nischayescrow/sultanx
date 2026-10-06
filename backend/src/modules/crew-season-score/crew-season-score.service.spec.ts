import { NotFoundException } from '@nestjs/common';
import { CrewSeasonScoreService } from './crew-season-score.service';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';

const CREW_A = '665f0c2a1b2c3d4e5f607182';
const CREW_B = '665f0c2a1b2c3d4e5f607199';
const USER_ME = 'user-me';
const USER_OTHER = 'user-other';

describe('CrewSeasonScoreService leaderboard', () => {
  const scoreRepo = {
    ensure: jest.fn(),
    deleteByCrewId: jest.fn(),
    findPage: jest.fn(),
    rankOf: jest.fn(),
    topContributors: jest.fn(),
    addContributorRankXp: jest.fn(),
  };
  const seasonService = {
    findActive: jest.fn(),
    requireActiveSeason: jest.fn(),
  };
  const crewMemberService = {
    findCrewIdByUserId: jest.fn(),
    findByUserIds: jest.fn(),
  };
  const crewService = { findCardsByIds: jest.fn() };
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

  const service = new CrewSeasonScoreService(
    scoreRepo as never,
    seasonService as never,
    crewMemberService as never,
    crewService as never,
    userService as never,
    gameSettingService as never,
    crewConfigService as never,
    localizationService as never,
  );

  const season = {
    seasonId: 1,
    name: { en: 'Season I', ar: 'الموسم الأول' },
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
  });

  it('returns a flat ranked list and marks the caller crew', async () => {
    seasonService.requireActiveSeason.mockResolvedValue(season);
    crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_B);
    scoreRepo.findPage.mockResolvedValue([
      { crewId: CREW_A, score: 49550 },
      { crewId: CREW_B, score: 48210 },
    ]);
    crewService.findCardsByIds.mockResolvedValue([oasis, desert]);

    const result = await service.getLeaderboard(USER_ME, 50, 0);

    expect(result.data.season).toEqual({
      seasonId: 1,
      name: 'Season I',
      endDate: '2026-10-23T16:00:00.000Z',
    });
    expect(result.data.maxMembers).toBe(30);
    expect(result.data.rows).toEqual([
      {
        id: CREW_A,
        name: 'Oasis Riders',
        isMine: false,
        rank: 1,
        score: 49550,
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

  it('rejects the list when no season is active', async () => {
    seasonService.requireActiveSeason.mockRejectedValue(
      new NotFoundException('No active season found'),
    );

    await expect(service.getLeaderboard(USER_ME)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('returns the crew above and the gap for the selected crew', async () => {
    seasonService.findActive.mockResolvedValue({ data: [season] });
    crewService.findCardsByIds.mockResolvedValue([oasis]);
    scoreRepo.rankOf.mockResolvedValue({
      score: 48210,
      rank: 7,
      aboveScore: 49550,
      aboveCrewId: CREW_A,
    });
    scoreRepo.topContributors.mockResolvedValue([
      { userId: USER_ME, score: 9840 },
      { userId: USER_OTHER, score: 8215 },
    ]);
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

    expect(result.rank).toBe(7);
    expect(result.score).toBe(48210);
    expect(result.gapToAbove).toBe(1340);
    expect(result.above).toEqual({
      rank: 6,
      name: 'Oasis Riders',
      tag: 'OASR',
      score: 49550,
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
        equipped_title: 20,
        role: 'Member',
      },
    ]);
  });

  it('returns no crew above when the selected crew is rank 1', async () => {
    seasonService.findActive.mockResolvedValue({ data: [season] });
    scoreRepo.rankOf.mockResolvedValue({
      score: 92480,
      rank: 1,
      aboveScore: null,
      aboveCrewId: null,
    });
    scoreRepo.topContributors.mockResolvedValue([]);
    userService.findIdentityByIds.mockResolvedValue([]);
    userService.getUsersWithEqpInventory.mockResolvedValue([]);
    crewMemberService.findByUserIds.mockResolvedValue([]);

    const result = await service.getCrewSeasonSummary(USER_ME, CREW_A);

    expect(result.rank).toBe(1);
    expect(result.gapToAbove).toBe(0);
    expect(result.above).toBeNull();
    expect(result.contributors).toEqual([]);
  });

  it('returns a null rank when the crew has no score this season', async () => {
    seasonService.findActive.mockResolvedValue({ data: [season] });
    scoreRepo.rankOf.mockResolvedValue(null);

    const result = await service.getCrewSeasonSummary(USER_ME, CREW_B);

    expect(result).toEqual({
      rank: null,
      score: 0,
      gapToAbove: 0,
      above: null,
      contributors: [],
    });
  });

  it('adds positive RankXP to the member crew using the config cap', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_A);
    seasonService.findActive.mockResolvedValue({ data: [season] });
    crewConfigService.getActive.mockResolvedValue({
      memberSeasonRankXpCap: 500,
    });

    await service.addMatchRankXp(USER_ME, 40);

    expect(scoreRepo.addContributorRankXp).toHaveBeenCalledWith(
      CREW_A,
      1,
      USER_ME,
      40,
      500,
    );
  });

  it('subtracts a loss from the member crew', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_A);
    seasonService.findActive.mockResolvedValue({ data: [season] });
    crewConfigService.getActive.mockResolvedValue({
      memberSeasonRankXpCap: 500,
    });

    await service.addMatchRankXp(USER_ME, -15);

    expect(scoreRepo.addContributorRankXp).toHaveBeenCalledWith(
      CREW_A,
      1,
      USER_ME,
      -15,
      500,
    );
  });

  it('does not write crew score for zero, a player with no crew, or no season', async () => {
    await service.addMatchRankXp(USER_ME, 0);

    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    await service.addMatchRankXp(USER_ME, 25);

    crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_A);
    seasonService.findActive.mockResolvedValue({ data: [] });
    await service.addMatchRankXp(USER_ME, -15);

    expect(scoreRepo.addContributorRankXp).not.toHaveBeenCalled();
  });

  it('treats a missing cap as uncapped', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(CREW_B);
    seasonService.findActive.mockResolvedValue({ data: [season] });
    crewConfigService.getActive.mockResolvedValue(null);

    await service.addMatchRankXp(USER_OTHER, 12);

    expect(scoreRepo.addContributorRankXp).toHaveBeenCalledWith(
      CREW_B,
      1,
      USER_OTHER,
      12,
      0,
    );
  });
});
