import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  CREW_CHANGED_EVENT,
  CrewService,
  cleanCrewName,
  isReservedCrewName,
  removedCrewName,
} from './crew.service';
import { CrewVisibility } from './schemas/crew.schema';
import { CrewMemberAction } from './dto/crew.dto';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewJoinState } from './types/crew.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { CHAT_FILTER_DEFAULTS } from '../config/keys/chat-filter.schema';

describe('CrewService', () => {
  const crewRepo = {
    nameTaken: jest.fn(),
    nameBlocked: jest.fn().mockResolvedValue(false),
    blockName: jest.fn(),
    unblockName: jest.fn().mockResolvedValue(undefined),
    tagTaken: jest.fn(),
    codeTaken: jest.fn(),
    create: jest.fn(),
    deleteById: jest.fn(),
    searchPublic: jest.fn(),
    findByCrewCode: jest.fn(),
    findById: jest.fn(),
    updateById: jest.fn(),
    setLeaderId: jest.fn(),
    decrementMemberCount: jest.fn(),
    addEmblems: jest.fn().mockResolvedValue(true),
    addStamp: jest.fn(),
    incCrewExp: jest.fn(),
  };
  const crewMemberService = {
    findCrewIdByUserId: jest.fn(),
    findByUserId: jest.fn(),
    addLeader: jest.fn(),
    deleteByCrewId: jest.fn(),
    setRole: jest.fn(),
    removeMember: jest.fn(),
    changeRole: jest.fn().mockResolvedValue(true),
    removeFromCrew: jest.fn().mockResolvedValue(true),
    listMemberUserIds: jest.fn().mockResolvedValue([]),
    countOfficers: jest.fn(),
    listRoleSlots: jest.fn().mockResolvedValue([{ userId: 'user-1', role: 0 }]),
  };
  const crewJoinRequestService = {
    deleteByCrewId: jest.fn(),
    deleteByUserId: jest.fn(),
    pendingRequestCrewIds: jest.fn().mockResolvedValue(new Set()),
    cancelRequestsForPrivate: jest.fn().mockResolvedValue(0),
  };
  const analytics = { emit: jest.fn() };
  const crewSeasonScoreService = {
    ensure: jest.fn(),
    deleteByCrewId: jest.fn(),
    refreshQuietly: jest.fn(),
    getActiveRow: jest.fn().mockResolvedValue(null),
    getSeasonRank: jest.fn().mockResolvedValue(7),
    getSeasonRanks: jest.fn().mockResolvedValue(new Map()),
    getCrewSeasonSummary: jest.fn().mockResolvedValue({
      rank: 7,
      score: 48210,
      gapToAbove: 1340,
      above: {
        rank: 6,
        name: 'Oasis Riders',
        tag: 'OASR',
        score: 49550,
      },
      contributors: [],
      standing: null,
      memberSeason: new Map([
        ['user-1', { rxp: 1700, matches: 6, qualified: true }],
      ]),
    }),
  };
  const findActive = jest.fn();
  const seasonService = {
    findActive,
    /** Like SeasonService: the first active season (tests use open seasons). */
    /** Like RankSeasonService.seasonIdAt (BF21). */
    seasonIdAt: jest.fn(
      async () =>
        (
          ((await findActive()) as { data: { seasonId: number }[] } | undefined)
            ?.data[0] ?? null
        )?.seasonId ?? null,
    ),
  };
  const localService = {
    translateByI18: jest.fn().mockReturnValue('Crew created successfully'),
  };
  const gameSettingService = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };
  const crewConfigService = {
    getActive: jest.fn().mockResolvedValue({
      id: 'cfg-1',
      maxMembers: 30,
      maxOfficers: 3,
      nameMinLength: 1,
      nameMaxLength: 20,
      tagMinLength: 3,
      tagMaxLength: 4,
      emblemIds: [1, 2, 3, 4, 5, 6, 7, 8],
    }),
  };
  const redisService = {
    get: jest.fn().mockResolvedValue(null),
    set: jest.fn(),
    del: jest.fn(),
    delLangKeys: jest.fn(),
  };
  const userService = {
    findFirstNamesByIds: jest.fn().mockResolvedValue(new Map()),
    findFullNamesByIds: jest.fn().mockResolvedValue(new Map()),
    findUserByPlayerId: jest.fn(),
    findPlayerByPlayerId: jest.fn(),
    getProfilesByMongoUserId: jest.fn().mockResolvedValue(
      new Map([
        [
          'user-1',
          {
            id: '1000000001',
            first_name: 'Habeeb01',
            avatar_id: 4,
            equipped_avatarFrame: 2,
            equipped_nameFrame: 1,
            equipped_title: { 12: 'Al-Amir' },
            rank_text: 'SALIK',
            rank_id: 6,
            level: 18,
            live_status: 1,
          },
        ],
      ]),
    ),
  };
  const socketService = {
    emitCrewMemberOnline: jest.fn(),
    emitCrewMemberRemoved: jest.fn(),
    emitToUser: jest.fn(),
  };
  const remoteConfig: Record<string, unknown> = {
    crew: {
      score: { min_member_matches: 5 },
      tier_thresholds: [500, 1500, 3000, 5000, 7500],
      seasons: [
        {
          season_id: 3,
          theme: 'Dunes',
          tier_emblems: ['CEM-011', 'CEM-012', 'CEM-013', 'CEM-014', 'CEM-015'],
        },
      ],
    },
    chat_filter: CHAT_FILTER_DEFAULTS,
  };
  const config = {
    get: jest.fn((key: string) => Promise.resolve(remoteConfig[key])),
  };
  const crewChatService = {
    deleteByCrewId: jest.fn(),
    purgeUser: jest.fn(),
    postRenamed: jest.fn(),
  };

  const service = new CrewService(
    crewRepo as never,
    crewMemberService as never,
    crewJoinRequestService as never,
    crewSeasonScoreService as never,
    seasonService as never,
    localService as never,
    gameSettingService as never,
    crewConfigService as never,
    redisService as never,
    userService as never,
    socketService as never,
    config as never,
    crewChatService as never,
    analytics as never,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    localService.translateByI18.mockReturnValue('Crew created successfully');
    crewMemberService.changeRole.mockResolvedValue(true);
    crewMemberService.removeFromCrew.mockResolvedValue(true);
    crewMemberService.listMemberUserIds.mockResolvedValue([]);
  });

  it('rejects create when the player is already in a crew', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');

    await expect(
      service.create('user-1', {
        name: 'Desert Kings',
        tag: 'DKNG',
        emblemId: 1,
        visibility: CrewVisibility.PUBLIC,
      }),
    ).rejects.toBeInstanceOf(ConflictException);

    expect(crewRepo.create).not.toHaveBeenCalled();
  });

  it('rejects create with a localized 400 when the crew name is taken', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewRepo.nameTaken.mockResolvedValue(true);
    localService.translateByI18.mockReturnValue(
      'This crew name is already taken',
    );

    await expect(
      service.create('user-1', {
        name: 'Desert Kings',
        tag: 'DKNG',
        emblemId: 1,
        visibility: CrewVisibility.PUBLIC,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(localService.translateByI18).toHaveBeenCalledWith(
      'common.CrewNameTaken',
      Language.ENGLISH,
    );
    expect(crewRepo.create).not.toHaveBeenCalled();
  });

  it('creates a public crew and a leader membership', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewRepo.nameTaken.mockResolvedValue(false);
    crewRepo.tagTaken.mockResolvedValue(false);
    crewRepo.codeTaken.mockResolvedValue(false);
    crewRepo.create.mockResolvedValue({
      _id: 'crew-1',
      name: 'Desert Kings',
      tag: 'DKNG',
      emblemId: 1,
      visibility: CrewVisibility.PUBLIC,
      crewCode: 'CR-48213',
      leaderId: 'user-1',
      memberCount: 1,
    });
    seasonService.findActive.mockResolvedValue({ data: [{ seasonId: 1 }] });

    const result = await service.create('user-1', {
      name: 'Desert Kings',
      tag: 'dkng',
      emblemId: 1,
      visibility: CrewVisibility.PUBLIC,
    });

    expect(crewRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'Desert Kings',
        nameLower: 'desert kings',
        tag: 'DKNG',
        leaderId: 'user-1',
        memberCount: 1,
      }),
    );
    expect(crewMemberService.addLeader).toHaveBeenCalledWith(
      'crew-1',
      'user-1',
    );
    expect(crewSeasonScoreService.ensure).toHaveBeenCalledWith('crew-1', 1);
    expect(result.message).toBe('Crew created successfully');
    expect(result.data.tag).toBe('DKNG');
    expect(result.data.crewCode).toBe('CR-48213');
    expect(result.data.myRole).toBe(0);
    expect(result.data.memberCount).toBe(1);
    expect(result.data.maxMembers).toBe(30);
    expect(result.data.seasonRank).toBe(7);
    expect(result.data.members).toHaveLength(1);
    expect(result.data.members[0].isMe).toBe(true);
    expect(result.data.members[0]).not.toHaveProperty('userId');
  });

  it('returns directory rows capped at 100 with leader, rank, and join state', async () => {
    crewRepo.searchPublic.mockResolvedValue([
      {
        _id: 'crew-open',
        name: 'Oasis Riders',
        tag: 'OASR',
        emblemId: 2,
        leaderId: 'leader-1',
        memberCount: 27,
        visibility: CrewVisibility.PUBLIC,
      },
      {
        _id: 'crew-full',
        name: 'Falcon Crew',
        tag: 'FLCN',
        emblemId: 4,
        leaderId: 'leader-2',
        memberCount: 30,
        visibility: CrewVisibility.PUBLIC,
      },
      {
        _id: 'crew-asked',
        name: 'Dune Drifters',
        tag: 'DUNE',
        emblemId: 1,
        leaderId: 'leader-1',
        memberCount: 22,
        visibility: CrewVisibility.PUBLIC,
      },
    ]);
    userService.findFullNamesByIds.mockResolvedValue(
      new Map([
        ['leader-1', 'Aisha Al Ketbi'],
        ['leader-2', 'Fares Al Harbi'],
      ]),
    );
    crewSeasonScoreService.getSeasonRanks.mockResolvedValue(
      new Map([
        ['crew-open', 6],
        ['crew-full', 3],
        ['crew-asked', null],
      ]),
    );
    crewJoinRequestService.pendingRequestCrewIds.mockResolvedValue(
      new Set(['crew-asked']),
    );

    const result = await service.search('user-2', 'oas');

    expect(crewRepo.searchPublic).toHaveBeenCalledWith('oas', 100);
    expect(result.data.maxMembers).toBe(30);
    expect(result.data.rows).toEqual([
      {
        id: 'crew-open',
        name: 'Oasis Riders',
        tag: 'OASR',
        emblemId: 2,
        leaderName: 'Aisha Al Ketbi',
        memberCount: 27,
        visibility: CrewVisibility.PUBLIC,
        seasonRank: 6,
        joinState: CrewJoinState.REQUEST,
      },
      {
        id: 'crew-full',
        name: 'Falcon Crew',
        tag: 'FLCN',
        emblemId: 4,
        leaderName: 'Fares Al Harbi',
        memberCount: 30,
        visibility: CrewVisibility.PUBLIC,
        seasonRank: 3,
        joinState: CrewJoinState.FULL,
      },
      {
        id: 'crew-asked',
        name: 'Dune Drifters',
        tag: 'DUNE',
        emblemId: 1,
        leaderName: 'Aisha Al Ketbi',
        memberCount: 22,
        visibility: CrewVisibility.PUBLIC,
        seasonRank: null,
        joinState: CrewJoinState.REQUESTED,
      },
    ]);
  });

  it('returns a private crew when the search is an exact crew code', async () => {
    crewRepo.findByCrewCode.mockResolvedValue({
      _id: 'crew-private',
      name: 'Night Run',
      tag: 'NITE',
      emblemId: 5,
      leaderId: 'leader-1',
      memberCount: 4,
      visibility: CrewVisibility.PRIVATE,
    });
    userService.findFullNamesByIds.mockResolvedValue(
      new Map([['leader-1', 'Omar Al Said']]),
    );
    crewSeasonScoreService.getSeasonRanks.mockResolvedValue(new Map());

    const result = await service.search('user-2', 'cr-48213');

    expect(crewRepo.findByCrewCode).toHaveBeenCalledWith('CR-48213');
    expect(crewRepo.searchPublic).not.toHaveBeenCalled();
    expect(result.data.rows).toEqual([
      expect.objectContaining({
        id: 'crew-private',
        name: 'Night Run',
        visibility: CrewVisibility.PRIVATE,
        seasonRank: null,
      }),
    ]);
  });

  it('returns only requested fields from Redis without loading Mongo', async () => {
    redisService.get.mockResolvedValueOnce(
      JSON.stringify({
        id: 'crew-1',
        name: 'Desert Kings',
        tag: 'DKNG',
        emblemId: 1,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-48213',
        memberCount: 1,
        maxMembers: 30,
        officerCount: 0,
        maxOfficers: 3,
        seasonRank: 7,
        members: [
          {
            id: '1000000001',
            first_name: 'Habeeb01',
            avatar_id: 4,
            equipped_avatarFrame: 2,
            equipped_nameFrame: 1,
            equipped_title: { 12: 'Al-Amir' },
            rank_text: 'SALIK',
            rank_id: 6,
            level: 18,
            role: 0,
            live_status: 1,
            userId: 'user-1',
          },
        ],
      }),
    );

    const result = await service.findById('user-1', 'crew-1', 'name,crewCode');

    expect(crewRepo.findById).not.toHaveBeenCalled();
    expect(redisService.set).not.toHaveBeenCalled();
    expect(result.data).toEqual({
      name: 'Desert Kings',
      crewCode: 'CR-48213',
    });
  });

  it('loads Mongo on a cache miss, stores the snapshot, and returns asked fields', async () => {
    crewRepo.findById.mockResolvedValue({
      _id: 'crew-1',
      name: 'Desert Kings',
      tag: 'DKNG',
      emblemId: 1,
      visibility: CrewVisibility.PUBLIC,
      crewCode: 'CR-48213',
      leaderId: 'user-1',
      memberCount: 1,
    });

    const result = await service.findById('user-2', 'crew-1', 'tag,myRole');

    expect(redisService.set).toHaveBeenCalledWith(
      'crewData:crew-1',
      expect.objectContaining({
        crewCode: 'CR-48213',
        members: [{ userId: 'user-1', role: 0 }],
      }),
    );
    expect(result.data).toEqual({ tag: 'DKNG', myRole: null });
  });

  it('fills member live status from the user profile on a cache hit', async () => {
    redisService.get.mockResolvedValueOnce(
      JSON.stringify({
        id: 'crew-1',
        name: 'Desert Kings',
        tag: 'DKNG',
        emblemId: 1,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-48213',
        memberCount: 1,
        maxMembers: 30,
        officerCount: 0,
        maxOfficers: 3,
        members: [{ userId: 'user-1', role: 0 }],
      }),
    );
    userService.getProfilesByMongoUserId.mockResolvedValueOnce(
      new Map([
        [
          'user-1',
          {
            id: '1000000001',
            first_name: 'Habeeb01',
            avatar_id: 4,
            equipped_avatarFrame: 2,
            equipped_nameFrame: 1,
            equipped_title: { 12: 'Al-Amir' },
            rank_text: 'SALIK',
            rank_id: 6,
            level: 18,
            live_status: 2,
          },
        ],
      ]),
    );

    const result = await service.findById('user-1', 'crew-1', 'members');

    expect(crewRepo.findById).not.toHaveBeenCalled();
    expect(result.data.members?.[0]).toEqual(
      expect.objectContaining({
        id: '1000000001',
        live_status: 2,
        isMe: true,
        role: 0,
      }),
    );
  });

  const crewCard = {
    _id: 'crew-1',
    name: 'Desert Kings',
    tag: 'DKNG',
    emblemId: 1,
    visibility: CrewVisibility.PUBLIC,
    crewCode: 'CR-48213',
    leaderId: 'user-1',
    memberCount: 18,
  };

  function asRoles(map: Record<string, CrewRole>) {
    crewRepo.findById.mockResolvedValue(crewCard);
    crewMemberService.findByUserId.mockImplementation(async (id: string) => {
      const role = map[id];
      if (role === undefined) return null;
      return { crewId: 'crew-1', userId: id, role };
    });
  }

  function target(userId: string) {
    userService.findUserByPlayerId.mockResolvedValue({ _id: userId });
  }

  async function expectRejected(
    callerId: string,
    dto: { playerId?: string; memberAction?: CrewMemberAction; name?: string },
    key: string,
  ) {
    localService.translateByI18.mockImplementation((i18Key: string) => i18Key);
    await expect(service.update(callerId, 'crew-1', dto)).rejects.toMatchObject(
      {
        message: key,
      },
    );
    expect(crewMemberService.setRole).not.toHaveBeenCalled();
    expect(crewMemberService.removeMember).not.toHaveBeenCalled();
    expect(crewMemberService.changeRole).not.toHaveBeenCalled();
    expect(crewMemberService.removeFromCrew).not.toHaveBeenCalled();
  }

  it('still updates the crew card and returns only a message', async () => {
    asRoles({ 'user-1': CrewRole.LEADER });
    crewRepo.nameTaken.mockResolvedValue(false);
    crewRepo.updateById.mockResolvedValue({
      ...crewCard,
      name: 'Oasis Riders',
    });

    const result = await service.update('user-1', 'crew-1', {
      name: 'Oasis Riders',
    });

    expect(crewRepo.updateById).toHaveBeenCalledWith(
      'crew-1',
      expect.objectContaining({
        name: 'Oasis Riders',
        nameLower: 'oasis riders',
      }),
    );
    expect(result).toEqual({ message: 'Crew created successfully' });
    expect(result).not.toHaveProperty('data');
  });

  it('rejects a card update from an officer', async () => {
    asRoles({ 'officer-1': CrewRole.OFFICER });
    await expectRejected(
      'officer-1',
      { name: 'Oasis Riders' },
      'common.CrewLeaderOnly',
    );
    expect(crewRepo.updateById).not.toHaveBeenCalled();
  });

  it('promotes a member to officer when a slot is open', async () => {
    asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
    target('user-2');
    crewMemberService.countOfficers.mockResolvedValue(2);

    const result = await service.update('user-1', 'crew-1', {
      playerId: '1000000002',
      memberAction: CrewMemberAction.PROMOTE,
    });

    expect(crewMemberService.changeRole).toHaveBeenCalledWith(
      'user-2',
      'crew-1',
      [CrewRole.MEMBER],
      CrewRole.OFFICER,
    );
    expect(result).toEqual({ message: 'Crew created successfully' });
    expect(result).not.toHaveProperty('data');
  });

  it.each([
    ['officer', CrewRole.OFFICER, 'common.CrewAlreadyOfficer'],
    ['leader', CrewRole.LEADER, 'common.CrewCannotChangeLeader'],
  ])('rejects promoting a %s', async (_label, role, key) => {
    asRoles({ 'user-1': CrewRole.LEADER, 'user-2': role });
    target('user-2');
    await expectRejected(
      'user-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.PROMOTE },
      key,
    );
  });

  it.each([
    ['officer', 'officer-1', CrewRole.OFFICER],
    ['member', 'member-1', CrewRole.MEMBER],
  ])('rejects a promotion from a %s', async (_label, callerId, role) => {
    asRoles({ [callerId]: role, 'user-2': CrewRole.MEMBER });
    target('user-2');
    await expectRejected(
      callerId,
      { playerId: '1000000002', memberAction: CrewMemberAction.PROMOTE },
      'common.CrewLeaderOnly',
    );
  });

  it('demotes an officer to member', async () => {
    asRoles({ 'user-1': CrewRole.LEADER, 'officer-2': CrewRole.OFFICER });
    target('officer-2');

    const result = await service.update('user-1', 'crew-1', {
      playerId: '1000000002',
      memberAction: CrewMemberAction.DEMOTE,
    });

    expect(crewMemberService.changeRole).toHaveBeenCalledWith(
      'officer-2',
      'crew-1',
      [CrewRole.OFFICER],
      CrewRole.MEMBER,
    );
    expect(socketService.emitCrewMemberOnline).toHaveBeenCalledWith(
      'officer-2',
    );
    expect(result).toEqual({ message: 'Crew created successfully' });
  });

  it.each([
    ['member', CrewRole.MEMBER, 'common.CrewDemoteOfficerOnly'],
    ['leader', CrewRole.LEADER, 'common.CrewCannotChangeLeader'],
  ])('rejects demoting a %s', async (_label, role, key) => {
    asRoles({ 'user-1': CrewRole.LEADER, 'user-2': role });
    target('user-2');
    await expectRejected(
      'user-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.DEMOTE },
      key,
    );
  });

  it.each([
    ['officer', 'officer-1', CrewRole.OFFICER],
    ['member', 'member-1', CrewRole.MEMBER],
  ])('rejects a demotion from a %s', async (_label, callerId, role) => {
    asRoles({ [callerId]: role, 'officer-2': CrewRole.OFFICER });
    target('officer-2');
    await expectRejected(
      callerId,
      { playerId: '1000000002', memberAction: CrewMemberAction.DEMOTE },
      'common.CrewLeaderOnly',
    );
  });

  it('rejects a promotion when officer slots are full', async () => {
    asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
    target('user-2');
    crewMemberService.countOfficers.mockResolvedValue(3);
    await expectRejected(
      'user-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.PROMOTE },
      'common.CrewOfficerLimitReached',
    );
  });

  it.each([
    ['member', CrewRole.MEMBER],
    ['officer', CrewRole.OFFICER],
  ])('hands leadership to a %s', async (_label, role) => {
    asRoles({ 'user-1': CrewRole.LEADER, 'user-2': role });
    target('user-2');

    const result = await service.update('user-1', 'crew-1', {
      playerId: '1000000002',
      memberAction: CrewMemberAction.MAKE_LEADER,
    });

    // the Leader steps down first, so a double tap can't make two Leaders
    expect(crewMemberService.changeRole).toHaveBeenNthCalledWith(
      1,
      'user-1',
      'crew-1',
      [CrewRole.LEADER],
      CrewRole.MEMBER,
    );
    expect(crewMemberService.changeRole).toHaveBeenNthCalledWith(
      2,
      'user-2',
      'crew-1',
      [CrewRole.MEMBER, CrewRole.OFFICER],
      CrewRole.LEADER,
    );
    expect(crewRepo.setLeaderId).toHaveBeenCalledWith('crew-1', 'user-2');
    expect(result).not.toHaveProperty('data');
  });

  it('rejects handing leadership to the current leader', async () => {
    asRoles({ 'user-1': CrewRole.LEADER });
    target('user-1');
    await expectRejected(
      'user-1',
      { playerId: '1000000001', memberAction: CrewMemberAction.MAKE_LEADER },
      'common.CrewCannotChangeLeader',
    );
  });

  it('rejects handing leadership from an officer', async () => {
    asRoles({ 'officer-1': CrewRole.OFFICER, 'user-2': CrewRole.MEMBER });
    target('user-2');
    await expectRejected(
      'officer-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.MAKE_LEADER },
      'common.CrewLeaderOnly',
    );
  });

  it.each([
    [
      'leader removes a member',
      'user-1',
      CrewRole.LEADER,
      'user-2',
      CrewRole.MEMBER,
    ],
    [
      'leader removes an officer',
      'user-1',
      CrewRole.LEADER,
      'officer-2',
      CrewRole.OFFICER,
    ],
    [
      'officer removes a member',
      'officer-1',
      CrewRole.OFFICER,
      'user-2',
      CrewRole.MEMBER,
    ],
  ])('%s', async (_label, callerId, callerRole, targetId, targetRole) => {
    asRoles({ [callerId]: callerRole, [targetId]: targetRole });
    target(targetId);

    const result = await service.update(callerId, 'crew-1', {
      playerId: '1000000002',
      memberAction: CrewMemberAction.REMOVE,
    });

    expect(crewMemberService.removeFromCrew).toHaveBeenCalledWith(
      targetId,
      'crew-1',
      callerRole === CrewRole.OFFICER
        ? [CrewRole.MEMBER]
        : [CrewRole.MEMBER, CrewRole.OFFICER],
    );
    expect(crewRepo.decrementMemberCount).toHaveBeenCalledWith('crew-1');
    expect(socketService.emitCrewMemberRemoved).toHaveBeenCalledWith(
      'crew-1',
      targetId,
    );
    expect(result).toEqual({ message: 'Crew created successfully' });
    expect(result).not.toHaveProperty('data');
  });

  it('rejects a leader leaving before handing over leadership', async () => {
    asRoles({ 'user-1': CrewRole.LEADER });
    target('user-1');
    await expectRejected(
      'user-1',
      { playerId: '1000000001', memberAction: CrewMemberAction.REMOVE },
      'common.CrewLeaderMustTransferBeforeLeave',
    );
  });

  it.each([
    ['officer', 'officer-1', CrewRole.OFFICER],
    ['member', 'member-1', CrewRole.MEMBER],
  ])('lets a %s leave the crew', async (_label, callerId, role) => {
    localService.translateByI18.mockReturnValue('Crew created successfully');
    asRoles({ [callerId]: role });
    target(callerId);

    const result = await service.update(callerId, 'crew-1', {
      playerId: '1000000001',
      memberAction: CrewMemberAction.REMOVE,
    });

    expect(crewMemberService.removeFromCrew).toHaveBeenCalledWith(
      callerId,
      'crew-1',
      [CrewRole.MEMBER, CrewRole.OFFICER],
    );
    expect(crewRepo.decrementMemberCount).toHaveBeenCalledWith('crew-1');
    expect(socketService.emitCrewMemberRemoved).toHaveBeenCalledWith(
      'crew-1',
      callerId,
    );
    expect(result).toEqual({ message: 'Crew created successfully' });
  });

  it.each([
    ['another officer', 'officer-2', CrewRole.OFFICER],
    ['the leader', 'user-1', CrewRole.LEADER],
  ])('rejects an officer removing %s', async (_label, targetId, role) => {
    asRoles({ 'officer-1': CrewRole.OFFICER, [targetId]: role });
    target(targetId);
    await expectRejected(
      'officer-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.REMOVE },
      'common.CrewOfficerRemovesMembersOnly',
    );
  });

  it('rejects a member removing someone', async () => {
    asRoles({ 'member-1': CrewRole.MEMBER, 'user-2': CrewRole.MEMBER });
    target('user-2');
    await expectRejected(
      'member-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.REMOVE },
      'common.OnlyCrewStaff',
    );
  });

  it('rejects a missing player, a player outside the crew, and a half-sent action', async () => {
    asRoles({ 'user-1': CrewRole.LEADER });
    userService.findUserByPlayerId.mockResolvedValue(null);
    await expectRejected(
      'user-1',
      { playerId: '1000000002', memberAction: CrewMemberAction.PROMOTE },
      'common.CrewPlayerNotFound',
    );

    userService.findUserByPlayerId.mockResolvedValue({ _id: 'outsider' });
    await expectRejected(
      'user-1',
      { playerId: '1000000009', memberAction: CrewMemberAction.REMOVE },
      'common.CrewMemberNotInCrew',
    );

    await expectRejected(
      'user-1',
      { memberAction: CrewMemberAction.PROMOTE },
      'common.CrewMemberActionRequired',
    );

    await expectRejected(
      'user-1',
      {
        name: 'Oasis Riders',
        playerId: '1000000002',
        memberAction: CrewMemberAction.PROMOTE,
      },
      'common.CrewUpdateOneChange',
    );
  });

  it('rejects unknown crew fields', async () => {
    await expect(
      service.findById('user-1', 'crew-1', 'name,not_a_field'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(redisService.get).not.toHaveBeenCalled();
  });

  describe('M11 crew rules', () => {
    beforeEach(() => {
      localService.translateByI18.mockImplementation((key: string) => key);
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    });

    it('rejects create with an emblem other than Rukn (R13)', async () => {
      await expect(
        service.create('user-1', {
          name: 'Desert Kings',
          tag: 'DKNG',
          emblemId: 11,
          visibility: CrewVisibility.PUBLIC,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewEmblemNotOwned' });
      expect(crewRepo.create).not.toHaveBeenCalled();
    });

    it('rejects a crew name or tag with a blocked word', async () => {
      await expect(
        service.create('user-1', {
          name: 'Sh1t Kings',
          tag: 'DKNG',
          visibility: CrewVisibility.PUBLIC,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewNameNotAllowed' });
      expect(crewRepo.create).not.toHaveBeenCalled();
    });

    it('disbands only when the Leader is the last member (R17)', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      await expect(service.remove('user-1', 'crew-1')).rejects.toMatchObject({
        message: 'common.CrewDisbandOnlyWhenAlone',
      });
      expect(crewRepo.deleteById).not.toHaveBeenCalled();

      crewRepo.findById.mockResolvedValue({ ...crewCard, memberCount: 1 });
      const result = await service.remove('user-1', 'crew-1');
      expect(crewMemberService.deleteByCrewId).toHaveBeenCalledWith('crew-1');
      expect(crewJoinRequestService.deleteByCrewId).toHaveBeenCalledWith(
        'crew-1',
      );
      expect(crewSeasonScoreService.deleteByCrewId).toHaveBeenCalledWith(
        'crew-1',
      );
      // Chat System R18: the text stays for report review until its TTL
      expect(crewChatService.deleteByCrewId).not.toHaveBeenCalled();
      expect(crewRepo.deleteById).toHaveBeenCalledWith('crew-1');
      expect(result).toEqual({ message: 'common.CrewDisbanded' });
    });

    it('disbands when the last member, the Leader, leaves', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.findById.mockResolvedValue({ ...crewCard, memberCount: 1 });
      target('user-1');

      await service.update('user-1', 'crew-1', {
        playerId: '1000000001',
        memberAction: CrewMemberAction.REMOVE,
      });

      expect(crewRepo.deleteById).toHaveBeenCalledWith('crew-1');
      expect(crewMemberService.removeMember).not.toHaveBeenCalled();
    });

    it('grants missing season tiers and equips the newest (R13)', async () => {
      crewRepo.findById.mockResolvedValue({
        ...crewCard,
        emblems: [{ seasonId: 3, tier: 1, earnedAt: new Date() }],
      });

      await service.grantSeasonTiers('crew-1', 3, 3);

      expect(crewRepo.addEmblems).toHaveBeenCalledWith(
        'crew-1',
        [
          expect.objectContaining({ seasonId: 3, tier: 2 }),
          expect.objectContaining({ seasonId: 3, tier: 3 }),
        ],
        13,
      );
    });

    it('records a tier with no art ID set without equipping it', async () => {
      crewRepo.findById.mockResolvedValue({ ...crewCard, emblems: [] });

      await service.grantSeasonTiers('crew-1', 4, 1);

      expect(crewRepo.addEmblems).toHaveBeenCalledWith(
        'crew-1',
        [expect.objectContaining({ seasonId: 4, tier: 1 })],
        null,
      );
    });

    it('does nothing when every reached tier is already owned', async () => {
      crewRepo.findById.mockResolvedValue({
        ...crewCard,
        emblems: [{ seasonId: 3, tier: 1, earnedAt: new Date() }],
      });

      await service.grantSeasonTiers('crew-1', 3, 1);

      expect(crewRepo.addEmblems).not.toHaveBeenCalled();
    });

    it('lists earned emblems newest first, then Rukn; the Leader can change', async () => {
      crewMemberService.findByUserId.mockResolvedValue({
        crewId: 'crew-1',
        userId: 'user-1',
        role: CrewRole.LEADER,
      });
      crewRepo.findById.mockResolvedValue({
        ...crewCard,
        emblemId: 12,
        emblems: [
          { seasonId: 3, tier: 1, earnedAt: new Date('2026-10-01') },
          { seasonId: 3, tier: 2, earnedAt: new Date('2026-10-05') },
        ],
        stamps: [{ seasonId: 3, place: 4 }],
      });

      const { data } = await service.getEmblems('user-1');

      expect(data.equippedId).toBe(12);
      expect(data.canChange).toBe(true);
      expect(data.emblems.map((e) => e.code)).toEqual([
        'CEM-012',
        'CEM-011',
        'CEM-001',
      ]);
      expect(data.emblems[0]).toMatchObject({
        name: 'Dunes · Tier II',
        equipped: true,
        topStampPlace: 4,
      });
    });

    it('rejects an emblem change to one the crew has not earned', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });

      await expectRejected(
        'user-1',
        { emblemId: 14 } as never,
        'common.CrewEmblemNotOwned',
      );
      expect(crewRepo.updateById).not.toHaveBeenCalled();
    });

    it("answers the caller's crew, or null without one", async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      await expect(service.findMine('user-9')).resolves.toEqual({ data: null });

      crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');
      const byId = jest
        .spyOn(service, 'findById')
        .mockResolvedValue({ data: { id: 'crew-1' } } as never);
      await expect(service.findMine('user-1')).resolves.toEqual({
        data: { id: 'crew-1' },
      });
      expect(byId).toHaveBeenCalledWith('user-1', 'crew-1');
      byId.mockRestore();
    });

    it('adds Crew EXP for a member and ignores players without a crew', async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');
      await service.addMatchExp('user-1', 152.6);
      expect(crewRepo.incCrewExp).toHaveBeenCalledWith('crew-1', 152);

      crewRepo.incCrewExp.mockClear();
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      await service.addMatchExp('user-2', 80);
      await service.addMatchExp('user-1', 0);
      expect(crewRepo.incCrewExp).not.toHaveBeenCalled();
    });

    describe('account deletion purge', () => {
      // EV-025 (Ashish FINAL 2026-12-08): sent when the deletion runs.
      const deletion = (userId: string, action: string) => ({
        name: 'social_event',
        userId,
        params: { action, crew_id: 'crew-1', source: 'account_deletion' },
      });

      it('clears requests and chat for a player with no crew', async () => {
        crewMemberService.findByUserId.mockResolvedValue(null);

        await service.purgeMember('user-9');

        expect(crewJoinRequestService.deleteByUserId).toHaveBeenCalledWith(
          'user-9',
        );
        expect(crewChatService.purgeUser).toHaveBeenCalledWith('user-9');
        expect(crewMemberService.removeMember).not.toHaveBeenCalled();
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('removes a member and refreshes the crew score', async () => {
        crewMemberService.findByUserId.mockResolvedValue({
          crewId: 'crew-1',
          userId: 'member-1',
          role: CrewRole.MEMBER,
        });

        await service.purgeMember('member-1');

        expect(crewMemberService.removeMember).toHaveBeenCalledWith('member-1');
        expect(crewRepo.decrementMemberCount).toHaveBeenCalledWith('crew-1');
        expect(socketService.emitCrewMemberRemoved).toHaveBeenCalledWith(
          'crew-1',
          'member-1',
        );
        expect(crewSeasonScoreService.refreshQuietly).toHaveBeenCalledWith(
          'crew-1',
        );
        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          deletion('member-1', 'crew_leave'),
        );
      });

      it('disbands the crew of a Leader who is alone', async () => {
        crewMemberService.findByUserId.mockResolvedValue({
          crewId: 'crew-1',
          userId: 'user-1',
          role: CrewRole.LEADER,
        });
        crewMemberService.listRoleSlots.mockResolvedValueOnce([
          { userId: 'user-1', role: CrewRole.LEADER },
        ]);

        await service.purgeMember('user-1');

        expect(crewRepo.deleteById).toHaveBeenCalledWith('crew-1');
        expect(crewMemberService.removeMember).not.toHaveBeenCalled();
        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          deletion('user-1', 'crew_disband'),
        );
      });

      it('hands a Leader crew to the first other slot before removing', async () => {
        crewMemberService.findByUserId.mockResolvedValue({
          crewId: 'crew-1',
          userId: 'user-1',
          role: CrewRole.LEADER,
        });
        crewMemberService.listRoleSlots.mockResolvedValueOnce([
          { userId: 'user-1', role: CrewRole.LEADER },
          { userId: 'officer-1', role: CrewRole.OFFICER },
          { userId: 'member-1', role: CrewRole.MEMBER },
        ]);

        await service.purgeMember('user-1');

        expect(crewMemberService.setRole).toHaveBeenCalledWith(
          'officer-1',
          CrewRole.LEADER,
        );
        expect(crewRepo.setLeaderId).toHaveBeenCalledWith(
          'crew-1',
          'officer-1',
        );
        expect(crewMemberService.removeMember).toHaveBeenCalledWith('user-1');
        expect(crewRepo.deleteById).not.toHaveBeenCalled();
        // The crew goes on: the deleted Leader leaves it.
        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          deletion('user-1', 'crew_leave'),
        );
      });
    });
  });

  describe('M21 round 2 · Remove Crew name (ADM-18b)', () => {
    const id = '64b000000000000000000001';
    const reported = {
      ...crewCard,
      _id: id,
      name: 'Bad Name',
      nameLower: 'bad name',
    };

    beforeEach(() => {
      crewRepo.findById.mockResolvedValue(reported);
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.nameBlocked.mockResolvedValue(false);
      crewRepo.blockName.mockResolvedValue('blk-1');
      crewRepo.updateById.mockResolvedValue({ ...reported });
    });

    it('renames the crew to "Crew {crew ID}" and blocks the old name', async () => {
      const result = await service.removeName(
        id,
        'staff-1',
        'moderation:case-1',
        'offensive_crew_name',
      );

      expect(crewRepo.blockName).toHaveBeenCalledWith({
        crewId: id,
        name: 'Bad Name',
        nameLower: 'bad name',
        removedBy: 'staff-1',
        ref: 'moderation:case-1',
      });
      expect(crewRepo.updateById).toHaveBeenCalledWith(id, {
        name: 'Crew CR-48213',
        nameLower: 'crew cr-48213',
        nameRemovedReason: 'offensive_crew_name',
        nameRemovedAt: expect.any(Date),
      });
      expect(redisService.del).toHaveBeenCalledWith(`crewData:${id}`);
      expect(result).toEqual({
        crewId: id,
        crewCode: 'CR-48213',
        leaderId: 'user-1',
        oldName: 'Bad Name',
        name: 'Crew CR-48213',
        changed: true,
      });
    });

    it('changes nothing when the name was already removed', async () => {
      crewRepo.findById.mockResolvedValue({
        ...reported,
        name: 'Crew CR-48213',
        nameLower: 'crew cr-48213',
      });

      const result = await service.removeName(id, 'staff-1');

      expect(result).toEqual(
        expect.objectContaining({ changed: false, oldName: null }),
      );
      expect(crewRepo.blockName).not.toHaveBeenCalled();
      expect(crewRepo.updateById).not.toHaveBeenCalled();
    });

    it('takes the block back when the rename fails', async () => {
      crewRepo.updateById.mockRejectedValue(new Error('write failed'));

      await expect(service.removeName(id, 'staff-1')).rejects.toThrow(
        'write failed',
      );
      expect(crewRepo.unblockName).toHaveBeenCalledWith('blk-1');
    });

    it('refuses when another crew already has the "Crew {crew ID}" name', async () => {
      crewRepo.nameTaken.mockResolvedValue(true);

      await expect(service.removeName(id, 'staff-1')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(crewRepo.blockName).not.toHaveBeenCalled();
    });

    it('answers 404 for a crew id that is not an ObjectId', async () => {
      await expect(
        service.removeName('crew-1', 'staff-1'),
      ).rejects.toMatchObject({ status: 404 });
      expect(crewRepo.findById).not.toHaveBeenCalled();
    });

    it('refuses a blocked name when creating a crew', async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewRepo.nameBlocked.mockResolvedValue(true);

      await expect(
        service.create('user-1', {
          name: 'bad NAME',
          tag: 'BADN',
          emblemId: 1,
          visibility: CrewVisibility.PUBLIC,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(crewRepo.nameBlocked).toHaveBeenCalledWith('bad name');
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.CrewNameTaken',
        Language.ENGLISH,
      );
      expect(crewRepo.create).not.toHaveBeenCalled();
    });

    it('a new name from the Leader ends the removed-name state', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.updateById.mockResolvedValue({
        ...crewCard,
        name: 'Oasis Riders',
      });

      await service.update('user-1', 'crew-1', { name: 'Oasis Riders' });

      expect(crewRepo.updateById).toHaveBeenCalledWith(
        'crew-1',
        expect.objectContaining({
          name: 'Oasis Riders',
          nameRemovedReason: null,
          nameRemovedAt: null,
        }),
      );
    });

    it('a new name posts "Crew renamed to {name}" in Crew Chat (Crew System #19)', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.updateById.mockResolvedValue({ ...crewCard });

      await service.update('user-1', 'crew-1', { name: '  Oasis   Riders ' });

      expect(crewChatService.postRenamed).toHaveBeenCalledWith(
        'crew-1',
        'Oasis Riders',
      );
    });

    it('no chat line when the name is the same or not changed', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.updateById.mockResolvedValue({ ...crewCard });

      await service.update('user-1', 'crew-1', { name: crewCard.name });
      await service.update('user-1', 'crew-1', {
        visibility: CrewVisibility.PRIVATE,
      });

      expect(crewChatService.postRenamed).not.toHaveBeenCalled();
    });

    it('a failed chat line does not undo the rename', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.updateById.mockResolvedValue({ ...crewCard });
      crewChatService.postRenamed.mockRejectedValueOnce(new Error('chat down'));

      await expect(
        service.update('user-1', 'crew-1', { name: 'Oasis Riders' }),
      ).resolves.toHaveProperty('message');
    });

    it('other card changes keep the removed-name state', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.updateById.mockResolvedValue({ ...crewCard });

      await service.update('user-1', 'crew-1', {
        visibility: CrewVisibility.PRIVATE,
      });

      expect(crewRepo.updateById).toHaveBeenCalledWith('crew-1', {
        visibility: CrewVisibility.PRIVATE,
      });
    });

    it('the removed-name state reaches the crew members only (SOC-12r / 12s)', async () => {
      const removed = { reason: 'impersonation', reasonLabel: 'Impersonation' };
      const cached = {
        members: [{ userId: 'user-1', role: CrewRole.LEADER }],
        nameRemoved: removed,
      };
      const summary = {
        rank: null,
        score: 0,
        gapToAbove: null,
        above: null,
        contributors: [],
      };
      const view = (viewer: string) =>
        (
          service as unknown as {
            toViewerDetail: (
              c: unknown,
              v: string,
              p: Map<string, unknown>,
              s: unknown,
            ) => { nameRemoved: unknown };
          }
        ).toViewerDetail(cached, viewer, new Map(), summary).nameRemoved;
      expect(view('user-1')).toEqual(removed);
      expect(view('user-9')).toBeNull();
    });

    describe('name check (SOC-12q / 12r)', () => {
      beforeEach(() => {
        crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');
        crewRepo.nameTaken.mockResolvedValue(false);
        crewRepo.nameBlocked.mockResolvedValue(false);
      });

      it('a free name is available; the own crew is left out', async () => {
        await expect(
          service.checkName('user-1', '  Oasis   Riders '),
        ).resolves.toEqual({
          data: { available: true, taken: false, message: null },
        });
        expect(crewRepo.nameTaken).toHaveBeenCalledWith(
          'oasis riders',
          'crew-1',
        );
      });

      it('a taken or blocked name is not (capitals do not count)', async () => {
        crewRepo.nameBlocked.mockResolvedValue(true);
        const res = await service.checkName('user-1', 'BAD name');
        expect(res.data.available).toBe(false);
        // "Taken" under the field, no toast (M21 round 3).
        expect(res.data.taken).toBe(true);
        expect(crewRepo.nameBlocked).toHaveBeenCalledWith('bad name');
        expect(localService.translateByI18).toHaveBeenCalledWith(
          'common.CrewNameTaken',
          Language.ENGLISH,
        );
      });

      it('a name outside the length rules is not, with the rule as the message', async () => {
        // The rules mock allows 1-20 characters.
        localService.translateByI18.mockImplementation(
          (key: string, _lang: unknown, args?: { min: number; max: number }) =>
            key === 'common.CrewNameLength' && args
              ? `Crew name must be ${args.min}-${args.max} characters`
              : key,
        );
        const res = await service.checkName('user-1', 'A'.repeat(21));
        expect(res.data.available).toBe(false);
        expect(res.data.taken).toBe(false);
        expect(res.data.message).toBe('Crew name must be 1-20 characters');
        expect(localService.translateByI18).toHaveBeenCalledWith(
          'common.CrewNameLength',
          Language.ENGLISH,
          { min: 1, max: 20 },
        );
        expect(crewRepo.nameTaken).not.toHaveBeenCalled();
      });

      it('works without a crew too', async () => {
        crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
        await service.checkName('user-1', 'Oasis Riders');
        expect(crewRepo.nameTaken).toHaveBeenCalledWith(
          'oasis riders',
          undefined,
        );
      });
    });

    it('refuses a blocked name on rename, for the crew it came from too', async () => {
      asRoles({ 'user-1': CrewRole.LEADER });
      crewRepo.nameBlocked.mockResolvedValue(true);

      await expect(
        service.update('user-1', 'crew-1', { name: 'Bad Name' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(crewRepo.updateById).not.toHaveBeenCalled();
    });

    describe('"Crew {crew ID}" names are reserved for moderation', () => {
      it('matches the fallback name in any case and spacing only', () => {
        expect(isReservedCrewName(removedCrewName('CR-48213'))).toBe(true);
        expect(isReservedCrewName('  crew   cr-10000 ')).toBe(true);
        expect(isReservedCrewName('CREW CR-7')).toBe(true);
        expect(isReservedCrewName('Crew CR-48213 X')).toBe(false);
        expect(isReservedCrewName('Crew Riders')).toBe(false);
        expect(isReservedCrewName('CR-48213')).toBe(false);
      });

      it('refuses one when creating a crew', async () => {
        crewMemberService.findCrewIdByUserId.mockResolvedValue(null);

        await expect(
          service.create('user-1', {
            name: 'Crew CR-55555',
            tag: 'SQAT',
            emblemId: 1,
            visibility: CrewVisibility.PUBLIC,
          }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(localService.translateByI18).toHaveBeenCalledWith(
          'common.CrewNameReserved',
          Language.ENGLISH,
        );
        expect(crewRepo.create).not.toHaveBeenCalled();
      });

      it('refuses one on rename', async () => {
        asRoles({ 'user-1': CrewRole.LEADER });

        await expect(
          service.update('user-1', 'crew-1', { name: 'crew cr-55555' }),
        ).rejects.toBeInstanceOf(BadRequestException);
        expect(crewRepo.updateById).not.toHaveBeenCalled();
      });

      it('name check says it is not available', async () => {
        crewMemberService.findCrewIdByUserId.mockResolvedValue(null);

        const res = await service.checkName('user-1', 'Crew CR-55555');
        expect(res.data.available).toBe(false);
        expect(res.data.taken).toBe(false);
        expect(localService.translateByI18).toHaveBeenCalledWith(
          'common.CrewNameReserved',
          Language.ENGLISH,
        );
        expect(crewRepo.nameTaken).not.toHaveBeenCalled();
      });
    });
  });

  describe('Crew full test fixes 2026-12-02', () => {
    const keys = () =>
      localService.translateByI18.mockImplementation((key: string) => key);

    it('a promotion that went past 3 Officers at once steps back (R2)', async () => {
      keys();
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      // 2 before (a slot is open); 4 after: another promotion landed meanwhile
      crewMemberService.countOfficers
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(4);

      await expect(
        service.update('user-1', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.PROMOTE,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewOfficerLimitReached' });
      expect(crewMemberService.changeRole).toHaveBeenNthCalledWith(
        2,
        'user-2',
        'crew-1',
        [CrewRole.OFFICER],
        CrewRole.MEMBER,
      );
      expect(socketService.emitCrewMemberOnline).not.toHaveBeenCalled();
    });

    it('a promotion of a player whose role changed meanwhile is refused', async () => {
      keys();
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      crewMemberService.countOfficers.mockResolvedValue(0);
      crewMemberService.changeRole.mockResolvedValueOnce(false);

      await expect(
        service.update('user-1', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.PROMOTE,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewPromoteMemberOnly' });
    });

    it('a second quick transfer finds no Leader to step down (no two Leaders)', async () => {
      keys();
      asRoles({ 'user-1': CrewRole.LEADER, 'user-3': CrewRole.MEMBER });
      target('user-3');
      crewMemberService.changeRole.mockResolvedValueOnce(false);

      await expect(
        service.update('user-1', 'crew-1', {
          playerId: '1000000003',
          memberAction: CrewMemberAction.MAKE_LEADER,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewLeaderOnly' });
      expect(crewMemberService.changeRole).toHaveBeenCalledTimes(1);
      expect(crewRepo.setLeaderId).not.toHaveBeenCalled();
    });

    it('a transfer to a player who just left puts the Leader back', async () => {
      keys();
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      crewMemberService.changeRole
        .mockResolvedValueOnce(true)
        .mockResolvedValueOnce(false);

      await expect(
        service.update('user-1', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.MAKE_LEADER,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewMemberNotInCrew' });
      expect(crewMemberService.changeRole).toHaveBeenNthCalledWith(
        3,
        'user-1',
        'crew-1',
        [CrewRole.MEMBER],
        CrewRole.LEADER,
      );
      expect(crewRepo.setLeaderId).not.toHaveBeenCalled();
    });

    it('a second kick of the same player does not lower the count again', async () => {
      keys();
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      crewMemberService.removeFromCrew.mockResolvedValueOnce(false);

      await expect(
        service.update('user-1', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.REMOVE,
        }),
      ).rejects.toMatchObject({ message: 'common.CrewMemberNotInCrew' });
      expect(crewRepo.decrementMemberCount).not.toHaveBeenCalled();
      expect(socketService.emitCrewMemberRemoved).not.toHaveBeenCalled();
    });

    it('tells every member and the promoted player at once (crew:changed)', async () => {
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      crewMemberService.countOfficers.mockResolvedValue(0);
      crewMemberService.listMemberUserIds.mockResolvedValue([
        'user-1',
        'user-2',
        'user-5',
      ]);

      await service.update('user-1', 'crew-1', {
        playerId: '1000000002',
        memberAction: CrewMemberAction.PROMOTE,
      });

      const told = socketService.emitToUser.mock.calls
        .filter((c) => c[1] === CREW_CHANGED_EVENT)
        .map((c) => c[0] as string);
      expect(told.sort()).toEqual(['user-1', 'user-2', 'user-5']);
      expect(socketService.emitToUser).toHaveBeenCalledWith(
        'user-2',
        CREW_CHANGED_EVENT,
        { crewId: 'crew-1' },
      );
    });

    it('a kicked player is told too, though no longer a member', async () => {
      asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
      target('user-2');
      crewMemberService.listMemberUserIds.mockResolvedValue(['user-1']);

      await service.update('user-1', 'crew-1', {
        playerId: '1000000002',
        memberAction: CrewMemberAction.REMOVE,
      });

      expect(socketService.emitToUser).toHaveBeenCalledWith(
        'user-2',
        CREW_CHANGED_EVENT,
        { crewId: 'crew-1' },
      );
      expect(socketService.emitToUser).toHaveBeenCalledWith(
        'user-1',
        CREW_CHANGED_EVENT,
        { crewId: 'crew-1' },
      );
    });

    it('a failed crew:changed send does not undo the action', async () => {
      asRoles({ 'user-1': CrewRole.LEADER, 'officer-2': CrewRole.OFFICER });
      target('officer-2');
      crewMemberService.listMemberUserIds.mockRejectedValueOnce(
        new Error('redis down'),
      );

      const result = await service.update('user-1', 'crew-1', {
        playerId: '1000000002',
        memberAction: CrewMemberAction.DEMOTE,
      });

      expect(result).toEqual({ message: 'Crew created successfully' });
    });

    const cachedCrew = (visibility: CrewVisibility) =>
      JSON.stringify({
        id: 'crew-1',
        name: 'Night Run',
        tag: 'NITE',
        emblemId: 1,
        visibility,
        crewCode: 'CR-48213',
        memberCount: 1,
        maxMembers: 30,
        officerCount: 0,
        maxOfficers: 3,
        members: [{ userId: 'user-1', role: CrewRole.LEADER }],
      });

    it.each([
      [
        'a non-member of a Private crew gets no Crew ID',
        CrewVisibility.PRIVATE,
        'user-9',
        null,
      ],
      [
        'a member of a Private crew gets it',
        CrewVisibility.PRIVATE,
        'user-1',
        'CR-48213',
      ],
      [
        'a non-member of a Public crew gets no Crew ID either (Crew #3: it joins directly)',
        CrewVisibility.PUBLIC,
        'user-9',
        null,
      ],
      [
        'a member of a Public crew gets it to share',
        CrewVisibility.PUBLIC,
        'user-1',
        'CR-48213',
      ],
    ])('%s (R7)', async (_label, visibility, viewer, code) => {
      redisService.get.mockResolvedValueOnce(cachedCrew(visibility));

      const result = await service.findById(viewer, 'crew-1', 'crewCode');

      expect(result.data).toEqual({ crewCode: code });
    });

    it('an exact Crew ID search lets the Captain ask the Private crew (R7)', async () => {
      crewRepo.findByCrewCode.mockResolvedValue({
        _id: 'crew-private',
        name: 'Night Run',
        tag: 'NITE',
        emblemId: 5,
        leaderId: 'leader-1',
        memberCount: 4,
        visibility: CrewVisibility.PRIVATE,
      });

      await service.search('user-2', 'CR-48213');

      expect(redisService.set).toHaveBeenCalledWith(
        'crewCodeSeen:user-2:crew-private',
        '1',
        24 * 60 * 60,
      );
    });

    it('a name or tag search marks nothing', async () => {
      crewRepo.searchPublic.mockResolvedValue([
        { ...crewCard, visibility: CrewVisibility.PUBLIC },
      ]);

      await service.search('user-2', 'desert');

      expect(redisService.set).not.toHaveBeenCalled();
    });

    it('a name and tag picked at once by two Captains answers 409, not 500', async () => {
      keys();
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.tagTaken.mockResolvedValue(false);
      crewRepo.codeTaken.mockResolvedValue(false);
      crewRepo.create.mockRejectedValueOnce({
        code: 11000,
        keyPattern: { tag: 1 },
      });

      const err = await service
        .create('user-1', {
          name: 'Desert Kings',
          tag: 'DKNG',
          visibility: CrewVisibility.PUBLIC,
        })
        .catch((e: unknown) => e);

      expect(err).toBeInstanceOf(ConflictException);
      expect(err).toMatchObject({ message: 'common.CrewTagTaken' });
    });

    it('other create errors still throw as they are', async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewRepo.nameTaken.mockResolvedValue(false);
      crewRepo.tagTaken.mockResolvedValue(false);
      crewRepo.codeTaken.mockResolvedValue(false);
      const boom = new Error('mongo down');
      crewRepo.create.mockRejectedValueOnce(boom);

      await expect(
        service.create('user-1', {
          name: 'Desert Kings',
          tag: 'DKNG',
          visibility: CrewVisibility.PUBLIC,
        }),
      ).rejects.toBe(boom);
    });

    it("server refusals are keyed for the Captain's language", async () => {
      keys();
      crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');
      await expect(
        service.create('user-1', {
          name: 'Desert Kings',
          tag: 'DKNG',
          visibility: CrewVisibility.PUBLIC,
        }),
      ).rejects.toMatchObject({ message: 'common.AlreadyInCrew' });

      asRoles({ 'user-1': CrewRole.LEADER });
      await expect(
        service.update('user-1', 'crew-1', {}),
      ).rejects.toMatchObject({ message: 'common.CrewNoFieldsToUpdate' });

      crewRepo.tagTaken.mockResolvedValue(true);
      await expect(
        service.update('user-1', 'crew-1', { tag: 'ABCD' }),
      ).rejects.toMatchObject({ message: 'common.CrewTagTaken' });

      asRoles({ 'member-1': CrewRole.MEMBER });
      await expect(service.remove('member-1', 'crew-1')).rejects.toMatchObject({
        message: 'common.CrewLeaderOnly',
      });
    });

    it('names drop hidden characters and full-width look-alikes (R3 unique)', () => {
      expect(cleanCrewName('Desert\u200B Kings')).toBe('Desert Kings');
      expect(cleanCrewName('\uFF24esert  Kings\u200F ')).toBe('Desert Kings');
      expect(cleanCrewName('\uFEFFNight\u2060Run')).toBe('NightRun');
      expect(cleanCrewName('\u0627\u0644\u0635\u0642\u0648\u0631')).toBe(
        '\u0627\u0644\u0635\u0642\u0648\u0631',
      );
    });

    it('a look-alike name is checked as the plain name', async () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewRepo.nameTaken.mockResolvedValue(true);

      const res = await service.checkName('user-1', 'Desert\u200B Kings');

      expect(crewRepo.nameTaken).toHaveBeenCalledWith(
        'desert kings',
        undefined,
      );
      expect(res.data.taken).toBe(true);
    });
  });
  describe('Ashish 2026-12-03 Crew answers', () => {
    const keys = () =>
      localService.translateByI18.mockImplementation((key: string) => key);
    const social = (
      userId: string,
      action: string,
      crewId = 'crew-1',
      source = 'player',
    ) => ({
      name: 'social_event',
      userId,
      params: { action, crew_id: crewId, source },
    });

    describe('EV-025 crew events from the server (#6)', () => {
      it('crew_create for the Captain who created it', async () => {
        crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
        crewRepo.nameTaken.mockResolvedValue(false);
        crewRepo.tagTaken.mockResolvedValue(false);
        crewRepo.codeTaken.mockResolvedValue(false);
        crewRepo.create.mockResolvedValue({ ...crewCard, memberCount: 1 });
        seasonService.findActive.mockResolvedValue({ data: [{ seasonId: 1 }] });

        await service.create('user-1', {
          name: 'Desert Kings',
          tag: 'DKNG',
          visibility: CrewVisibility.PUBLIC,
        });

        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-1', 'crew_create'),
        );
      });

      it('no crew_create when the create fails', async () => {
        keys();
        crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-9');

        await expect(
          service.create('user-1', {
            name: 'Desert Kings',
            tag: 'DKNG',
            visibility: CrewVisibility.PUBLIC,
          }),
        ).rejects.toBeDefined();
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('crew_leave for a Captain who leaves', async () => {
        asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
        target('user-2');

        await service.update('user-2', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.REMOVE,
        });

        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-2', 'crew_leave'),
        );
      });

      it('crew_kick for the kicked Captain (maybe offline), not the kicker', async () => {
        asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
        target('user-2');

        await service.update('user-1', 'crew-1', {
          playerId: '1000000002',
          memberAction: CrewMemberAction.REMOVE,
        });

        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-2', 'crew_kick'),
        );
      });

      it('crew_disband when the Leader disbands (SOC-14d)', async () => {
        asRoles({ 'user-1': CrewRole.LEADER });
        crewRepo.findById.mockResolvedValue({ ...crewCard, memberCount: 1 });

        await service.remove('user-1', 'crew-1');

        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-1', 'crew_disband'),
        );
      });

      it('crew_disband when the last member, the Leader, leaves', async () => {
        asRoles({ 'user-1': CrewRole.LEADER });
        crewRepo.findById.mockResolvedValue({ ...crewCard, memberCount: 1 });
        target('user-1');

        await service.update('user-1', 'crew-1', {
          playerId: '1000000001',
          memberAction: CrewMemberAction.REMOVE,
        });

        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-1', 'crew_disband'),
        );
      });

      it('no event when a kick is refused', async () => {
        keys();
        asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
        target('user-2');
        crewMemberService.removeFromCrew.mockResolvedValueOnce(false);

        await expect(
          service.update('user-1', 'crew-1', {
            playerId: '1000000002',
            memberAction: CrewMemberAction.REMOVE,
          }),
        ).rejects.toBeDefined();
        expect(analytics.emit).not.toHaveBeenCalled();
      });
    });

    describe('EV-025 admin panel crew changes (Ashish FINAL 2026-12-08)', () => {
      const adminDto = {
        name: 'Desert  Kings ',
        tag: 'dkng',
        emblemId: 3,
        visibility: CrewVisibility.PRIVATE,
        leaderPlayerId: '1000000007',
      };
      const player = (id: string | null) =>
        userService.findPlayerByPlayerId.mockResolvedValueOnce(
          id ? { _id: id } : null,
        );

      it('create with a leader: crew_create for the leader, source admin', async () => {
        player('user-7');
        crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
        crewRepo.nameTaken.mockResolvedValue(false);
        crewRepo.tagTaken.mockResolvedValue(false);
        crewRepo.codeTaken.mockResolvedValue(false);
        crewRepo.create.mockResolvedValue({ ...crewCard, _id: 'crew-7' });
        seasonService.findActive.mockResolvedValue({ data: [{ seasonId: 1 }] });

        const res = await service.adminCreate(adminDto);

        expect(userService.findPlayerByPlayerId).toHaveBeenCalledWith(
          '1000000007',
          { _id: 1 },
        );
        expect(crewRepo.create).toHaveBeenCalledWith(
          expect.objectContaining({
            name: 'Desert Kings',
            nameLower: 'desert kings',
            tag: 'DKNG',
            emblemId: 3,
            visibility: CrewVisibility.PRIVATE,
            leaderId: 'user-7',
            memberCount: 1,
          }),
        );
        expect(crewMemberService.addLeader).toHaveBeenCalledWith(
          'crew-7',
          'user-7',
        );
        expect(res).toEqual({
          message: 'Crew created successfully',
          id: 'crew-7',
        });
        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-7', 'crew_create', 'crew-7', 'admin'),
        );
      });

      it('create: a leader already in a crew is refused, no event', async () => {
        player('user-7');
        crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-9');

        await expect(service.adminCreate(adminDto)).rejects.toThrow(
          'That player is already in a crew',
        );
        expect(crewRepo.create).not.toHaveBeenCalled();
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('create: an unknown leader Player ID is a 404', async () => {
        player(null);

        await expect(service.adminCreate(adminDto)).rejects.toThrow(
          'User not found.',
        );
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('delete: crew_disband for every member, source admin', async () => {
        crewRepo.findById.mockResolvedValue(crewCard);
        crewMemberService.listMemberUserIds.mockResolvedValueOnce([
          'user-1',
          'user-2',
          'user-3',
        ]);

        const res = await service.adminDelete('crew-1');

        expect(crewMemberService.deleteByCrewId).toHaveBeenCalledWith('crew-1');
        expect(crewJoinRequestService.deleteByCrewId).toHaveBeenCalledWith(
          'crew-1',
        );
        expect(crewSeasonScoreService.deleteByCrewId).toHaveBeenCalledWith(
          'crew-1',
        );
        expect(crewRepo.deleteById).toHaveBeenCalledWith('crew-1');
        expect(res).toEqual({ message: 'Crew deleted successfully' });
        expect(analytics.emit.mock.calls.map((c) => c[0])).toEqual([
          social('user-1', 'crew_disband', 'crew-1', 'admin'),
          social('user-2', 'crew_disband', 'crew-1', 'admin'),
          social('user-3', 'crew_disband', 'crew-1', 'admin'),
        ]);
      });

      it('delete: a missing crew is a 404, no event', async () => {
        crewRepo.findById.mockResolvedValue(null);

        await expect(service.adminDelete('crew-1')).rejects.toThrow(
          'Crew not found',
        );
        expect(crewRepo.deleteById).not.toHaveBeenCalled();
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('remove member: crew_kick for that Captain, source admin', async () => {
        asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.OFFICER });
        player('user-2');

        const res = await service.adminRemoveMember('crew-1', '1000000002');

        expect(crewMemberService.removeFromCrew).toHaveBeenCalledWith(
          'user-2',
          'crew-1',
          [CrewRole.MEMBER, CrewRole.OFFICER],
        );
        expect(crewJoinRequestService.deleteByUserId).toHaveBeenCalledWith(
          'user-2',
        );
        expect(crewRepo.decrementMemberCount).toHaveBeenCalledWith('crew-1');
        expect(socketService.emitCrewMemberRemoved).toHaveBeenCalledWith(
          'crew-1',
          'user-2',
        );
        expect(res).toEqual({ message: 'Crew member updated successfully' });
        expect(analytics.emit).toHaveBeenCalledTimes(1);
        expect(analytics.emit).toHaveBeenCalledWith(
          social('user-2', 'crew_kick', 'crew-1', 'admin'),
        );
      });

      it('remove member: the Leader is refused, no event', async () => {
        asRoles({ 'user-1': CrewRole.LEADER, 'user-2': CrewRole.MEMBER });
        player('user-1');

        await expect(
          service.adminRemoveMember('crew-1', '1000000001'),
        ).rejects.toThrow('Transfer leadership before removing the leader');
        expect(crewMemberService.removeFromCrew).not.toHaveBeenCalled();
        expect(analytics.emit).not.toHaveBeenCalled();
      });

      it('remove member: a Captain of another crew is refused, no event', async () => {
        asRoles({ 'user-1': CrewRole.LEADER });
        player('user-5');

        await expect(
          service.adminRemoveMember('crew-1', '1000000005'),
        ).rejects.toThrow('Player is not in this crew');
        expect(analytics.emit).not.toHaveBeenCalled();
      });
    });

    describe('switch to Private cancels pending requests (#4)', () => {
      it.each([
        [
          'Public to Private cancels them',
          CrewVisibility.PUBLIC,
          CrewVisibility.PRIVATE,
          1,
        ],
        [
          'Private to Private changes nothing',
          CrewVisibility.PRIVATE,
          CrewVisibility.PRIVATE,
          0,
        ],
        [
          'Private to Public changes nothing',
          CrewVisibility.PRIVATE,
          CrewVisibility.PUBLIC,
          0,
        ],
      ])('%s', async (_label, from, to, calls) => {
        asRoles({ 'user-1': CrewRole.LEADER });
        crewRepo.findById.mockResolvedValue({ ...crewCard, visibility: from });
        crewRepo.updateById.mockResolvedValue({ ...crewCard, visibility: to });

        await service.update('user-1', 'crew-1', { visibility: to });

        expect(
          crewJoinRequestService.cancelRequestsForPrivate,
        ).toHaveBeenCalledTimes(calls);
        if (calls) {
          expect(
            crewJoinRequestService.cancelRequestsForPrivate,
          ).toHaveBeenCalledWith('crew-1');
        }
      });
    });

    describe('Crew ID search joins a Private crew directly (#7)', () => {
      const byCode = (
        memberCount: number,
        visibility = CrewVisibility.PRIVATE,
      ) => {
        crewRepo.findByCrewCode.mockResolvedValue({
          _id: 'crew-private',
          name: 'Night Run',
          tag: 'NITE',
          emblemId: 5,
          leaderId: 'leader-1',
          memberCount,
          visibility,
        });
        crewSeasonScoreService.getSeasonRanks.mockResolvedValue(new Map());
      };

      it('a Public crew found by its exact Crew ID keeps Request to join (#6, round 2 #13)', async () => {
        byCode(4, CrewVisibility.PUBLIC);

        const result = await service.search('user-2', 'CR-48213');

        expect(result.data.rows[0].joinState).toBe(CrewJoinState.REQUEST);
      });

      it('a Public crew found by its Crew ID with a pending request says Requested', async () => {
        byCode(4, CrewVisibility.PUBLIC);
        crewJoinRequestService.pendingRequestCrewIds.mockResolvedValueOnce(
          new Set(['crew-private']),
        );

        const result = await service.search('user-2', 'CR-48213');

        expect(result.data.rows[0].joinState).toBe(CrewJoinState.REQUESTED);
      });

      it('a Private crew found by its exact Crew ID says Join', async () => {
        byCode(4);
        crewJoinRequestService.pendingRequestCrewIds.mockResolvedValueOnce(
          new Set(['crew-private']),
        );

        const result = await service.search('user-2', 'CR-48213');

        expect(result.data.rows[0].joinState).toBe(CrewJoinState.JOIN);
      });

      it('a full crew found by its Crew ID still says full', async () => {
        byCode(30);

        const result = await service.search('user-2', 'CR-48213');

        expect(result.data.rows[0].joinState).toBe(CrewJoinState.FULL);
      });

      it('a name search keeps Request to join', async () => {
        crewRepo.searchPublic.mockResolvedValue([crewCard]);
        crewSeasonScoreService.getSeasonRanks.mockResolvedValue(new Map());

        const result = await service.search('user-2', 'desert');

        expect(result.data.rows[0].joinState).toBe(CrewJoinState.REQUEST);
      });
    });

    describe("another crew's page (SOC-15, #1 and #2)", () => {
      const profile = {
        id: '1000000001',
        first_name: 'Habeeb',
        avatar_id: 3,
        equipped_avatarFrame: 1,
        equipped_nameFrame: 1,
        equipped_title: {},
        rank_text: 'SAQR',
        rank_id: 4,
        level: 27,
        live_status: 1,
      };
      const cached = {
        id: 'crew-1',
        name: 'Desert Kings',
        tag: 'DKNG',
        emblemId: 1,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-48213',
        memberCount: 1,
        maxMembers: 30,
        officerCount: 0,
        maxOfficers: 3,
        members: [{ userId: 'user-1', role: CrewRole.LEADER }],
      };
      const summary = {
        rank: 4,
        score: 1104,
        gapToAbove: 96,
        above: { rank: 3, name: 'Falcons', tag: 'FLCN' },
        contributors: [
          {
            rank: 1,
            score: 1500,
            isMe: false,
            id: '1000000001',
            role: 'leader',
          },
        ],
        standing: {},
        memberSeason: new Map([
          ['user-1', { rxp: 1500, matches: 12, qualified: true }],
        ]),
      };
      const view = (viewer: string) =>
        (
          service as unknown as {
            toViewerDetail: (
              c: unknown,
              v: string,
              p: Map<string, unknown>,
              s: unknown,
            ) => Record<string, unknown> & {
              members: Record<string, unknown>[];
              contributors: Record<string, unknown>[];
            };
          }
        ).toViewerDetail(
          cached,
          viewer,
          new Map([['user-1', profile]]),
          summary,
        );

      it('another crew: members are name, role and rank badge (no RXP)', () => {
        const member = view('user-9').members[0];

        expect(member).toMatchObject({
          first_name: 'Habeeb',
          role: CrewRole.LEADER,
          rank_id: 4,
        });
        expect(member).not.toHaveProperty('season_rxp');
        expect(member).not.toHaveProperty('ranked_matches');
        expect(member).not.toHaveProperty('qualified');
      });

      it('another crew: board position only, no score (#11, round 2 #12)', () => {
        const page = view('user-9');

        expect(page.seasonRank).toBe(4);
        expect(page).not.toHaveProperty('score');
      });

      it('another crew: top members without RXP, no crew above, no gap', () => {
        const page = view('user-9');

        expect(page.contributors).toEqual([
          { rank: 1, isMe: false, id: '1000000001', role: 'leader' },
        ]);
        expect(page.above).toBeNull();
        expect(page.gapToAbove).toBe(0);
        expect(page.crewCode).toBeNull();
      });

      it('my own crew keeps RXP, the crew above and the gap', () => {
        const page = view('user-1');

        expect(page.members[0]).toMatchObject({
          season_rxp: 1500,
          ranked_matches: 12,
          qualified: true,
        });
        expect(page.contributors[0]).toMatchObject({ score: 1500 });
        expect(page.score).toBe(1104);
        expect(page.seasonRank).toBe(4);
        expect(page.above).toEqual({ rank: 3, name: 'Falcons', tag: 'FLCN' });
        expect(page.gapToAbove).toBe(96);
        expect(page.crewCode).toBe('CR-48213');
      });
    });
  });

  describe('BF53 TC-903 · SOC-15 Emblems owned / total', () => {
    const crewDoc = (emblems: { seasonId: number; tier: number }[]) => ({
      _id: 'crew-1',
      name: 'Desert Kings',
      tag: 'DKNG',
      emblemId: 1,
      visibility: CrewVisibility.PUBLIC,
      crewCode: 'CR-48213',
      leaderId: 'user-1',
      memberCount: 1,
      emblems: emblems.map((e) => ({ ...e, earnedAt: new Date() })),
    });
    const counts = async (viewer = 'user-2') =>
      (await service.findById(viewer, 'crew-1', 'emblemsOwned,emblemsTotal'))
        .data;
    const seasons = (remoteConfig.crew as { seasons: unknown[] }).seasons;

    beforeEach(() => {
      redisService.get.mockResolvedValue(null);
      findActive.mockResolvedValue({ data: [{ seasonId: 3 }] });
    });
    afterEach(() => {
      (remoteConfig.crew as { seasons: unknown[] }).seasons = seasons;
      findActive.mockReset();
    });

    it('another crew: Rukn + each earned Tier, of Rukn + 5 Tiers per season so far', async () => {
      crewRepo.findById.mockResolvedValue(
        crewDoc([
          { seasonId: 3, tier: 1 },
          { seasonId: 3, tier: 2 },
          { seasonId: 3, tier: 2 }, // a repeated grant counts once
        ]),
      );
      expect(await counts()).toEqual({ emblemsOwned: 3, emblemsTotal: 6 });
      expect(redisService.set).toHaveBeenCalledWith(
        'crewData:crew-1',
        expect.objectContaining({ emblemsOwned: 3 }),
      );
    });

    it('a new crew owns Rukn only', async () => {
      crewRepo.findById.mockResolvedValue(crewDoc([]));
      expect(await counts()).toEqual({ emblemsOwned: 1, emblemsTotal: 6 });
    });

    it('a season after the current one is not counted yet', async () => {
      (remoteConfig.crew as { seasons: unknown[] }).seasons = [
        ...seasons,
        {
          season_id: 4,
          theme: 'Oasis',
          tier_emblems: ['CEM-016', 'CEM-017', 'CEM-018', 'CEM-019', 'CEM-020'],
        },
      ];
      crewRepo.findById.mockResolvedValue(crewDoc([{ seasonId: 3, tier: 1 }]));
      expect(await counts()).toEqual({ emblemsOwned: 2, emblemsTotal: 6 });
    });

    it('no current season: the total is what the crew owns', async () => {
      findActive.mockResolvedValue(undefined);
      crewRepo.findById.mockResolvedValue(crewDoc([{ seasonId: 3, tier: 1 }]));
      expect(await counts()).toEqual({ emblemsOwned: 2, emblemsTotal: 2 });
    });

    it('an older cache entry without the count reads Rukn (1)', async () => {
      redisService.get.mockResolvedValueOnce(
        JSON.stringify({
          id: 'crew-1',
          name: 'Desert Kings',
          tag: 'DKNG',
          emblemId: 1,
          visibility: CrewVisibility.PUBLIC,
          crewCode: 'CR-48213',
          memberCount: 1,
          maxMembers: 30,
          officerCount: 0,
          maxOfficers: 3,
          members: [{ userId: 'user-1', role: 0 }],
        }),
      );
      expect(await counts()).toEqual({ emblemsOwned: 1, emblemsTotal: 6 });
      expect(crewRepo.findById).not.toHaveBeenCalled();
    });
  });
});
