import { BadRequestException, ConflictException } from '@nestjs/common';
import { CrewService } from './crew.service';
import { CrewVisibility } from './schemas/crew.schema';
import { CrewJoinState } from './types/crew.type';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('CrewService', () => {
  const crewRepo = {
    nameTaken: jest.fn(),
    tagTaken: jest.fn(),
    codeTaken: jest.fn(),
    create: jest.fn(),
    deleteById: jest.fn(),
    searchPublic: jest.fn(),
    findById: jest.fn(),
  };
  const crewMemberService = {
    findCrewIdByUserId: jest.fn(),
    addLeader: jest.fn(),
    deleteByCrewId: jest.fn(),
    listDetailMembers: jest.fn().mockResolvedValue({
      officerCount: 0,
      myRole: 0,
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
          isMe: true,
          live_status: 1,
          userId: 'user-1',
        },
      ],
    }),
  };
  const crewJoinRequestService = {
    deleteByCrewId: jest.fn(),
    pendingRequestCrewIds: jest.fn().mockResolvedValue(new Set()),
  };
  const crewSeasonScoreService = {
    ensure: jest.fn(),
    deleteByCrewId: jest.fn(),
    getSeasonRank: jest.fn().mockResolvedValue(7),
    getSeasonRanks: jest.fn().mockResolvedValue(new Map()),
  };
  const seasonService = { findActive: jest.fn() };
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
    delLangKeys: jest.fn(),
  };
  const userService = {
    findFirstNamesByIds: jest.fn().mockResolvedValue(new Map()),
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
  );

  beforeEach(() => {
    jest.clearAllMocks();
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
      },
      {
        _id: 'crew-full',
        name: 'Falcon Crew',
        tag: 'FLCN',
        emblemId: 4,
        leaderId: 'leader-2',
        memberCount: 30,
      },
      {
        _id: 'crew-asked',
        name: 'Dune Drifters',
        tag: 'DUNE',
        emblemId: 1,
        leaderId: 'leader-1',
        memberCount: 22,
      },
    ]);
    userService.findFirstNamesByIds.mockResolvedValue(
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
        seasonRank: null,
        joinState: CrewJoinState.REQUESTED,
      },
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
      'crewData:crew-1:lang:en',
      expect.objectContaining({
        crewCode: 'CR-48213',
        members: [expect.objectContaining({ userId: 'user-1' })],
      }),
    );
    expect(result.data).toEqual({ tag: 'DKNG', myRole: null });
  });

  it('rejects unknown crew fields', async () => {
    await expect(
      service.findById('user-1', 'crew-1', 'name,not_a_field'),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(redisService.get).not.toHaveBeenCalled();
  });
});
