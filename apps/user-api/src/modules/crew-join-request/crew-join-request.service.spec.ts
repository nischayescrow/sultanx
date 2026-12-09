import { ForbiddenException } from '@nestjs/common';
import { CrewJoinRequestService } from './crew-join-request.service';
import { CrewJoinRequestRepository } from './repositories/crew-join-request.repository';
import {
  CrewJoinKind,
  CrewJoinStatus,
} from './schemas/crew-join-request.schema';
import { CrewRole } from '../crew-member/schemas/crew-member.schema';
import { CrewVisibility } from '../crew/schemas/crew.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { UserLiveStatus } from '../user/schemas/user.schema';

describe('CrewJoinRequestService', () => {
  const requestRepo = {
    findPendingForUser: jest.fn().mockResolvedValue([]),
    findPendingByCrew: jest.fn().mockResolvedValue([]),
    findPendingBetween: jest.fn().mockResolvedValue(null),
    findPendingInvitesForUsers: jest.fn().mockResolvedValue([]),
    create: jest.fn(),
    findById: jest.fn(),
    setStatus: jest.fn(),
    cancelOtherRequests: jest.fn().mockResolvedValue([]),
    cancelPendingRequestsOfCrew: jest.fn().mockResolvedValue([]),
    countInvitesSentSince: jest.fn().mockResolvedValue(0),
  };
  const crewMemberService = {
    findByUserId: jest.fn(),
    findCrewIdByUserId: jest.fn(),
    addMember: jest.fn(),
    listStaffUserIds: jest.fn().mockResolvedValue([]),
    findByUserIds: jest.fn().mockResolvedValue([]),
  };
  const crewService = {
    findRecord: jest.fn(),
    findCardsByIds: jest.fn().mockResolvedValue([]),
    seasonRanks: jest.fn().mockResolvedValue(new Map()),
    reserveMemberSlot: jest.fn().mockResolvedValue(true),
    releaseMemberSlot: jest.fn(),
    memberAdded: jest.fn(),
    clearDetailCache: jest.fn(),
  };
  const userService = {
    getUsersWithEqpInventory: jest.fn().mockResolvedValue([]),
    findIdentityByIds: jest.fn().mockResolvedValue([]),
    findUserByPlayerId: jest.fn(),
    findFullNamesByIds: jest.fn().mockResolvedValue(new Map()),
  };
  const gameSettingService = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
    getUsersLang: jest.fn().mockResolvedValue(new Map()),
  };
  const crewConfigService = {
    getActive: jest.fn().mockResolvedValue({ maxMembers: 30 }),
  };
  const friendReqService = {
    getAllFriendIds: jest.fn().mockResolvedValue([]),
  };
  const recentPlayerService = {
    findByRecentPlayerId: jest.fn().mockResolvedValue(null),
    getCurrRecentPlayers: jest.fn().mockResolvedValue([]),
  };
  const redisService = {
    getConnectedUserIds: jest.fn().mockResolvedValue([]),
    exists: jest.fn().mockResolvedValue(false),
    del: jest.fn(),
  };
  const analytics = { emit: jest.fn() };
  const blocks = {
    hasBlocked: jest.fn().mockResolvedValue(false),
  };
  const localService = {
    translateByI18: jest.fn((key: string) => key),
  };
  const socketService = {
    emitToUser: jest.fn(),
    emitCrewMemberJoined: jest.fn(),
  };

  const service = new CrewJoinRequestService(
    requestRepo as never,
    crewMemberService as never,
    crewService as never,
    userService as never,
    gameSettingService as never,
    crewConfigService as never,
    friendReqService as never,
    recentPlayerService as never,
    redisService as never,
    localService as never,
    socketService as never,
    undefined,
    blocks as never,
    analytics as never,
  );

  const client = () =>
    ({
      data: { user: 'user-1' },
      emit: jest.fn(),
    }) as never;

  beforeEach(() => {
    jest.clearAllMocks();
    crewConfigService.getActive.mockResolvedValue({ maxMembers: 30 });
    gameSettingService.getUserLang.mockResolvedValue(Language.ENGLISH);
    requestRepo.cancelOtherRequests.mockResolvedValue([]);
    requestRepo.findPendingBetween.mockResolvedValue(null);
    requestRepo.findPendingForUser.mockResolvedValue([]);
    requestRepo.countInvitesSentSince.mockResolvedValue(0);
    redisService.exists.mockResolvedValue(false);
    blocks.hasBlocked.mockResolvedValue(false);
    crewService.reserveMemberSlot.mockResolvedValue(true);
  });

  it('returns a flat join-request row with the crew size bar', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.LEADER,
    });
    requestRepo.findPendingByCrew.mockResolvedValue([
      {
        _id: 'req-1',
        userId: 'user-8',
        createdAt: new Date('2026-10-05T04:20:00.000Z'),
      },
    ]);
    crewService.findRecord.mockResolvedValue({ memberCount: 18 });
    userService.findIdentityByIds.mockResolvedValue([
      { userId: 'user-8', playerId: '1000000008' },
    ]);
    userService.getUsersWithEqpInventory.mockResolvedValue([
      {
        id: '1000000008',
        first_name: 'Yousef Haddad',
        last_name: 'Haddad',
        avatar_id: 3,
        equipped_avatarFrame: 2,
        equipped_nameFrame: 1,
        rank_text: 'SALIK',
        rank_id: 6,
        level: 12,
        live_status: UserLiveStatus.ONLINE,
      },
    ]);

    const result = await service.listJoinRequests('user-1');

    expect(result.data).toEqual({
      memberCount: 18,
      maxMembers: 30,
      spotsLeft: 12,
      requests: [
        {
          id: 'req-1',
          status: CrewJoinStatus.PENDING,
          createdAt: new Date('2026-10-05T04:20:00.000Z'),
          playerId: '1000000008',
          first_name: 'Yousef Haddad',
          avatar_id: 3,
          equipped_avatarFrame: 2,
          equipped_nameFrame: 1,
          // user report 2026-12-03: the row's identity ids (identityIds: the legacy ones when the read has no UI 2 ids)
          photo_id: 3,
          photo_frame_id: 2,
          name_frame_id: 1,
          rank_text: 'SALIK',
          rank_id: 6,
          level: 12,
        },
      ],
    });
    expect(result.data.requests[0]).not.toHaveProperty('player');
  });

  it('rejects a member who lists join requests', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.MEMBER,
    });

    await expect(service.listJoinRequests('user-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(requestRepo.findPendingByCrew).not.toHaveBeenCalled();
  });

  it('sends a join request and notifies online staff', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      _id: 'crew-1',
      name: 'Oasis Riders',
      visibility: CrewVisibility.PUBLIC,
      memberCount: 10,
    });
    requestRepo.create.mockResolvedValue({
      _id: 'req-1',
      createdAt: new Date('2026-09-30T00:00:00Z'),
    });
    crewMemberService.listStaffUserIds.mockResolvedValue(['leader-1']);
    redisService.getConnectedUserIds.mockResolvedValue(['leader-1']);
    gameSettingService.getUsersLang.mockResolvedValue(
      new Map([['leader-1', Language.ENGLISH]]),
    );
    userService.getUsersWithEqpInventory.mockResolvedValue([
      {
        id: '1000000001',
        first_name: 'Yousef',
        last_name: 'Nasser',
        equipped_avatarFrame: 2,
        equipped_nameFrame: 1,
        equipped_title: { 20: 'NO TITLE' },
        rank_text: 'SALIK',
        rank_id: 6,
        level: 18,
        picture: null,
        avatar_id: 4,
        live_status: UserLiveStatus.ONLINE,
      },
    ]);

    const result = await service.sendJoinRequest(client(), 'crew-1');

    expect(result).toEqual({ ok: true, status: 200 });
    expect(requestRepo.create).toHaveBeenCalledWith({
      crewId: 'crew-1',
      userId: 'user-1',
      kind: CrewJoinKind.REQUEST,
    });
    expect(socketService.emitToUser).toHaveBeenCalledWith(
      'leader-1',
      'crew:join:requested',
      {
        requestId: 'req-1',
        createdAt: new Date('2026-09-30T00:00:00Z'),
        playerId: '1000000001',
        firstName: 'Yousef',
        last_name: 'Nasser',
        equipped_avatarFrame: 2,
        equipped_nameFrame: 1,
        photo_id: 4,
        photo_frame_id: 2,
        name_frame_id: 1,
        equipped_title: { 20: 'NO TITLE' },
        rank_text: 'SALIK',
        rank_id: 6,
        level: 18,
        picture: null,
        avatar_id: 4,
        live_status: UserLiveStatus.ONLINE,
      },
    );
  });

  it.each([CrewVisibility.PRIVATE])(
    "a Private crew's Crew ID joins at once, with no request (Crew #7; visibility %s)",
    async (visibility) => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewService.findRecord.mockResolvedValue({
        _id: 'crew-private',
        name: 'Night Run',
        visibility,
        memberCount: 4,
      });
      // the Captain searched the exact Crew ID (CrewService.search marks it)
      redisService.exists.mockResolvedValue(true);
      const socket = client() as unknown as { emit: jest.Mock };

      const result = await service.sendJoinRequest(
        socket as never,
        'crew-private',
      );

      expect(redisService.exists).toHaveBeenCalledWith(
        'crewCodeSeen:user-1:crew-private',
      );
      expect(result).toEqual({ ok: true, status: 200 });
      expect(requestRepo.create).not.toHaveBeenCalled();
      expect(crewService.reserveMemberSlot).toHaveBeenCalledWith(
        'crew-private',
        30,
      );
      expect(crewMemberService.addMember).toHaveBeenCalledWith(
        'crew-private',
        'user-1',
      );
      expect(requestRepo.setStatus).not.toHaveBeenCalled();
      // the Captain's open requests elsewhere end (R4 one crew)
      expect(requestRepo.cancelOtherRequests).toHaveBeenCalledWith(
        'user-1',
        null,
      );
      expect(redisService.del).toHaveBeenCalledWith(
        'crewCodeSeen:user-1:crew-private',
      );
      expect(socketService.emitToUser).toHaveBeenCalledWith(
        'user-1',
        'crew:join:resolved',
        {
          crewId: 'crew-private',
          requestId: null,
          status: CrewJoinStatus.ACCEPTED,
        },
      );
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.CrewJoinedByCrewId',
        Language.ENGLISH,
        { name: 'Night Run' },
      );
      expect(analytics.emit).toHaveBeenCalledWith({
        name: 'social_event',
        userId: 'user-1',
        params: {
          action: 'crew_join',
          crew_id: 'crew-private',
          source: 'player',
        },
      });
    },
  );

  it('a Public crew found by its Crew ID still sends a request (Crew #6, round 2 #13)', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      _id: 'crew-1',
      name: 'Oasis Riders',
      visibility: CrewVisibility.PUBLIC,
      memberCount: 10,
    });
    // a Crew ID search marked it (e.g. while the crew was Private)
    redisService.exists.mockResolvedValue(true);
    requestRepo.create.mockResolvedValue({ _id: 'req-7' });

    const result = await service.sendJoinRequest(client(), 'crew-1');

    expect(result).toEqual({ ok: true, status: 200 });
    expect(requestRepo.create).toHaveBeenCalledWith({
      crewId: 'crew-1',
      userId: 'user-1',
      kind: CrewJoinKind.REQUEST,
    });
    expect(crewService.reserveMemberSlot).not.toHaveBeenCalled();
    expect(crewMemberService.addMember).not.toHaveBeenCalled();
    expect(socketService.emitToUser).not.toHaveBeenCalledWith(
      'user-1',
      'crew:join:resolved',
      expect.anything(),
    );
  });

  it('a Crew ID join is refused when the crew is full (R1)', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      name: 'Night Run',
      visibility: CrewVisibility.PRIVATE,
      memberCount: 30,
    });
    redisService.exists.mockResolvedValue(true);
    crewService.reserveMemberSlot.mockResolvedValue(false);
    const socket = client() as unknown as { emit: jest.Mock };

    const result = await service.sendJoinRequest(
      socket as never,
      'crew-private',
    );

    expect(result).toEqual({ ok: false, status: 400 });
    expect(socket.emit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'common.CrewIsFull',
    });
    expect(crewMemberService.addMember).not.toHaveBeenCalled();
    expect(analytics.emit).not.toHaveBeenCalled();
  });

  it('a Crew ID join is refused while the Captain is in a crew (R4)', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-mine');
    redisService.exists.mockResolvedValue(true);

    const result = await service.sendJoinRequest(client(), 'crew-private');

    expect(result).toEqual({ ok: false, status: 400 });
    expect(crewMemberService.addMember).not.toHaveBeenCalled();
  });

  it('refuses a request to a private crew not found by its Crew ID (R7)', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      _id: 'crew-private',
      visibility: CrewVisibility.PRIVATE,
      memberCount: 4,
    });
    redisService.exists.mockResolvedValue(false);
    const socket = client() as unknown as { emit: jest.Mock };

    const result = await service.sendJoinRequest(
      socket as never,
      'crew-private',
    );

    expect(result).toEqual({ ok: false, status: 403 });
    expect(socket.emit).toHaveBeenCalledWith('message', {
      status: 403,
      message: 'common.CrewIsPrivate',
    });
    expect(requestRepo.create).not.toHaveBeenCalled();
  });

  it('a public crew needs no Crew ID', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      visibility: CrewVisibility.PUBLIC,
      memberCount: 4,
    });
    requestRepo.create.mockResolvedValue({ _id: 'req-9' });

    const result = await service.sendJoinRequest(client(), 'crew-1');

    expect(result).toEqual({ ok: true, status: 200 });
    expect(requestRepo.create).toHaveBeenCalledWith({
      crewId: 'crew-1',
      userId: 'user-1',
      kind: CrewJoinKind.REQUEST,
    });
    expect(crewMemberService.addMember).not.toHaveBeenCalled();
  });

  describe('request and invite limits (Crew #5)', () => {
    const publicCrew = () => {
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewService.findRecord.mockResolvedValue({
        visibility: CrewVisibility.PUBLIC,
        memberCount: 4,
      });
      requestRepo.create.mockResolvedValue({ _id: 'req-9' });
    };
    const open = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ _id: `req-${i}` }));

    it('a 6th open join request is refused (max 5 per Captain)', async () => {
      publicCrew();
      requestRepo.findPendingForUser.mockResolvedValue(open(5));
      const socket = client() as unknown as { emit: jest.Mock };

      const result = await service.sendJoinRequest(socket as never, 'crew-1');

      expect(result).toEqual({ ok: false, status: 400 });
      expect(requestRepo.findPendingForUser).toHaveBeenCalledWith(
        'user-1',
        CrewJoinKind.REQUEST,
      );
      expect(localService.translateByI18).toHaveBeenCalledWith(
        'common.CrewJoinRequestLimit',
        Language.ENGLISH,
        { max: 5 },
      );
      expect(requestRepo.create).not.toHaveBeenCalled();
    });

    it('the 5th open join request goes through', async () => {
      publicCrew();
      requestRepo.findPendingForUser.mockResolvedValue(open(4));

      const result = await service.sendJoinRequest(client(), 'crew-1');

      expect(result).toEqual({ ok: true, status: 200 });
      expect(requestRepo.create).toHaveBeenCalled();
    });

    it('the open-request limit comes from the admin crew config', async () => {
      publicCrew();
      crewConfigService.getActive.mockResolvedValue({
        maxMembers: 30,
        maxOpenJoinRequests: 2,
      });
      requestRepo.findPendingForUser.mockResolvedValue(open(2));

      const result = await service.sendJoinRequest(client(), 'crew-1');

      expect(result).toEqual({ ok: false, status: 400 });
      expect(requestRepo.create).not.toHaveBeenCalled();
    });

    it('a second request to the same crew says already requested (1 per crew)', async () => {
      publicCrew();
      requestRepo.findPendingBetween.mockResolvedValue({ _id: 'req-1' });
      requestRepo.findPendingForUser.mockResolvedValue(open(5));
      const socket = client() as unknown as { emit: jest.Mock };

      await service.sendJoinRequest(socket as never, 'crew-1');

      expect(socket.emit).toHaveBeenCalledWith('message', {
        status: 400,
        message: 'common.CrewJoinAlreadyRequested',
      });
    });

    const inviteSetup = () => {
      crewMemberService.findByUserId.mockResolvedValue({
        crewId: 'crew-1',
        role: CrewRole.OFFICER,
      });
      userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
      friendReqService.getAllFriendIds.mockResolvedValue(['user-9']);
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewService.findRecord.mockResolvedValue({
        name: 'Oasis Riders',
        memberCount: 12,
      });
      requestRepo.create.mockResolvedValue({ _id: 'invite-9' });
    };

    it('the 31st invite of the Riyadh day is refused (max 30 per crew)', async () => {
      inviteSetup();
      requestRepo.countInvitesSentSince.mockResolvedValue(30);
      jest
        .useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] })
        .setSystemTime(new Date('2026-12-03T22:30:00Z'));
      try {
        const result = await service.sendInvite(client(), '1000000009');

        expect(result).toEqual({ ok: false, status: 400 });
        // 22:30Z is 01:30 on 4 Dec in Riyadh: that day began 3 Dec 21:00Z
        expect(requestRepo.countInvitesSentSince).toHaveBeenCalledWith(
          'crew-1',
          new Date('2026-12-03T21:00:00.000Z'),
        );
        expect(localService.translateByI18).toHaveBeenCalledWith(
          'common.CrewInviteDailyLimit',
          Language.ENGLISH,
          { max: 30 },
        );
        expect(requestRepo.create).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('the 30th invite of the day goes through', async () => {
      inviteSetup();
      requestRepo.countInvitesSentSince.mockResolvedValue(29);

      const result = await service.sendInvite(client(), '1000000009');

      expect(result).toEqual({ ok: true, status: 200 });
      expect(requestRepo.create).toHaveBeenCalled();
    });

    it('a second invite to the same Captain says already sent (1 open per crew)', async () => {
      inviteSetup();
      requestRepo.findPendingBetween.mockResolvedValue({ _id: 'invite-1' });
      const socket = client() as unknown as { emit: jest.Mock };

      await service.sendInvite(socket as never, '1000000009');

      expect(socket.emit).toHaveBeenCalledWith('message', {
        status: 400,
        message: 'common.CrewInviteAlreadySent',
      });
      expect(requestRepo.create).not.toHaveBeenCalled();
    });
  });

  it('a switch to Private cancels pending requests; staff are told, the requester is not (Crew #4)', async () => {
    requestRepo.cancelPendingRequestsOfCrew.mockResolvedValue([
      { _id: 'req-1', crewId: 'crew-1', userId: 'user-7' },
      { _id: 'req-2', crewId: 'crew-1', userId: 'user-8' },
    ]);
    crewMemberService.listStaffUserIds.mockResolvedValue(['leader-1']);
    redisService.getConnectedUserIds.mockResolvedValue(['leader-1']);

    const count = await service.cancelRequestsForPrivate('crew-1');

    expect(count).toBe(2);
    expect(requestRepo.cancelPendingRequestsOfCrew).toHaveBeenCalledWith(
      'crew-1',
    );
    const targets = socketService.emitToUser.mock.calls.map(
      (call: unknown[]) => call[0],
    );
    expect(targets).not.toContain('user-7');
    expect(targets).not.toContain('user-8');
    expect(socketService.emitToUser).toHaveBeenCalledWith(
      'leader-1',
      'crew:join:removed',
      { crewId: 'crew-1', requestId: 'req-1' },
    );
  });

  it('rejects a duplicate join request', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      visibility: CrewVisibility.PUBLIC,
      memberCount: 1,
    });
    requestRepo.findPendingBetween.mockResolvedValue({ _id: 'req-1' });

    const socket = client();
    const result = await service.sendJoinRequest(socket, 'crew-1');

    expect(result).toEqual({ ok: false, status: 400 });
    expect(requestRepo.create).not.toHaveBeenCalled();
  });

  it('rejects a request when the crew is full', async () => {
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      visibility: CrewVisibility.PUBLIC,
      memberCount: 30,
    });

    const result = await service.sendJoinRequest(client(), 'crew-1');

    expect(result).toEqual({ ok: false, status: 400 });
    expect(requestRepo.create).not.toHaveBeenCalled();
  });

  it('accepts a request, adds a member, and clears other pending rows', async () => {
    requestRepo.findById.mockResolvedValue({
      _id: 'req-1',
      crewId: 'crew-1',
      userId: 'user-2',
      kind: CrewJoinKind.REQUEST,
      status: CrewJoinStatus.PENDING,
    });
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.LEADER,
    });
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      memberCount: 10,
      name: 'Oasis Riders',
    });
    crewMemberService.listStaffUserIds.mockResolvedValue(['user-1']);

    const result = await service.respondJoinRequest(client(), 'req-1', true);

    expect(result).toEqual({ ok: true, status: 200 });
    expect(crewMemberService.addMember).toHaveBeenCalledWith(
      'crew-1',
      'user-2',
    );
    expect(crewService.reserveMemberSlot).toHaveBeenCalledWith('crew-1', 30);
    expect(crewService.memberAdded).toHaveBeenCalledWith('crew-1');
    expect(crewService.releaseMemberSlot).not.toHaveBeenCalled();
    expect(requestRepo.setStatus).toHaveBeenCalledWith(
      'req-1',
      CrewJoinStatus.ACCEPTED,
    );
    expect(requestRepo.cancelOtherRequests).toHaveBeenCalledWith(
      'user-2',
      'req-1',
    );
    expect(socketService.emitCrewMemberJoined).toHaveBeenCalledWith('user-2');
    expect(socketService.emitToUser).toHaveBeenCalledWith(
      'user-2',
      'crew:join:resolved',
      expect.objectContaining({ status: CrewJoinStatus.ACCEPTED }),
    );
    // EV-025 from the server, for the Captain who joined (maybe offline)
    expect(analytics.emit).toHaveBeenCalledWith({
      name: 'social_event',
      userId: 'user-2',
      params: { action: 'crew_join', crew_id: 'crew-1', source: 'player' },
    });
  });

  describe('accept: member cap and slot (R1)', () => {
    const pendingRequest = () => {
      requestRepo.findById.mockResolvedValue({
        _id: 'req-1',
        crewId: 'crew-1',
        userId: 'user-2',
        kind: CrewJoinKind.REQUEST,
        status: CrewJoinStatus.PENDING,
      });
      crewMemberService.findByUserId.mockResolvedValue({
        crewId: 'crew-1',
        role: CrewRole.LEADER,
      });
      crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
      crewService.findRecord.mockResolvedValue({ memberCount: 29 });
    };

    it('says full when the last slot went to another accept meanwhile', async () => {
      pendingRequest();
      crewService.reserveMemberSlot.mockResolvedValue(false);

      const result = await service.respondJoinRequest(client(), 'req-1', true);

      expect(result).toEqual({ ok: false, status: 400 });
      expect(crewMemberService.addMember).not.toHaveBeenCalled();
      expect(requestRepo.setStatus).not.toHaveBeenCalled();
    });

    it('gives the slot back when the member row cannot be added', async () => {
      pendingRequest();
      crewMemberService.addMember.mockRejectedValueOnce({ code: 11000 });

      const result = await service.respondJoinRequest(client(), 'req-1', true);

      expect(result).toEqual({ ok: false, status: 400 });
      expect(crewService.releaseMemberSlot).toHaveBeenCalledWith('crew-1');
      expect(crewService.memberAdded).not.toHaveBeenCalled();
    });

    it("keeps the new member's invites pending (R8 never expire)", async () => {
      const lean = jest.fn().mockResolvedValue([{ _id: 'req-2' }]);
      const model = {
        find: jest.fn().mockReturnValue({ lean }),
        updateMany: jest.fn(),
      };
      const repo = new CrewJoinRequestRepository(model as never);
      const userId = '6b0000000000000000000001';
      const keepId = '6b0000000000000000000002';

      await repo.cancelOtherRequests(userId, keepId);

      const filter = model.find.mock.calls[0][0] as Record<string, unknown>;
      expect(filter.kind).toBe(CrewJoinKind.REQUEST);
      expect(filter.status).toBe(CrewJoinStatus.PENDING);
      // only the request rows read above are cancelled; invites stay
      expect(model.updateMany).toHaveBeenCalledWith(
        { _id: { $in: ['req-2'] }, status: CrewJoinStatus.PENDING },
        { $set: { status: CrewJoinStatus.CANCELLED } },
      );
    });
  });

  it.each([
    ['the target blocked the sender', 'user-9', 'user-1'],
    ['the sender blocked the target', 'user-1', 'user-9'],
  ])(
    'refuses an invite when %s (Chat #16)',
    async (_label, blocker, blocked) => {
      crewMemberService.findByUserId.mockResolvedValue({
        crewId: 'crew-1',
        role: CrewRole.LEADER,
      });
      userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
      friendReqService.getAllFriendIds.mockResolvedValue(['user-9']);
      blocks.hasBlocked.mockImplementation(
        async (a: string, b: string) => a === blocker && b === blocked,
      );

      const socket = client() as unknown as { emit: jest.Mock };
      const result = await service.sendInvite(socket as never, '1000000009');

      expect(result).toEqual({ ok: false, status: 403 });
      expect(socket.emit).toHaveBeenCalledWith('message', {
        status: 403,
        message: 'common.CrewInviteBlocked',
      });
      expect(requestRepo.create).not.toHaveBeenCalled();
    },
  );

  it('rejects an invite when the target is not a friend or recent player', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.OFFICER,
    });
    userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
    friendReqService.getAllFriendIds.mockResolvedValue(['user-3']);
    recentPlayerService.findByRecentPlayerId.mockResolvedValue(null);

    const result = await service.sendInvite(client(), '1000000009');

    expect(result).toEqual({ ok: false, status: 400 });
    expect(requestRepo.create).not.toHaveBeenCalled();
  });

  it('sends a flat invite notice to an online player', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.LEADER,
    });
    userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
    friendReqService.getAllFriendIds.mockResolvedValue(['user-9']);
    crewMemberService.findCrewIdByUserId.mockResolvedValue(null);
    crewService.findRecord.mockResolvedValue({
      name: 'Oasis Riders',
      memberCount: 12,
    });
    requestRepo.create.mockResolvedValue({
      _id: 'invite-1',
      createdAt: new Date('2026-09-30T09:10:00.000Z'),
    });
    redisService.getConnectedUserIds.mockResolvedValue(['user-9']);
    crewService.findCardsByIds.mockResolvedValue([
      {
        id: 'crew-1',
        name: 'Oasis Riders',
        tag: 'OASR',
        emblemId: 3,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-10482',
        leaderId: 'leader-1',
        memberCount: 12,
      },
    ]);
    userService.findFullNamesByIds.mockResolvedValue(
      new Map([
        ['leader-1', 'Aisha Al Ketbi'],
        ['user-1', 'Zain Drift'],
      ]),
    );
    crewService.seasonRanks.mockResolvedValue(new Map([['crew-1', 6]]));

    const result = await service.sendInvite(client(), '1000000009');

    expect(result).toEqual({ ok: true, status: 200 });
    expect(socketService.emitToUser).toHaveBeenCalledWith(
      'user-9',
      'crew:invite:received',
      {
        invitationId: 'invite-1',
        status: CrewJoinStatus.PENDING,
        inviteCreatedAt: new Date('2026-09-30T09:10:00.000Z'),
        crewId: 'crew-1',
        crewCode: 'CR-10482',
        crewName: 'Oasis Riders',
        emblemId: 3,
        tag: 'OASR',
        leaderName: 'Aisha Al Ketbi',
        invitedByName: 'Zain Drift',
        seasonRank: 6,
        visibility: CrewVisibility.PUBLIC,
        memberCount: 12,
        maxMembers: 30,
      },
    );
  });

  it('sends an invite when the target is already in another crew', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.OFFICER,
    });
    userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
    friendReqService.getAllFriendIds.mockResolvedValue(['user-9']);
    crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-2');
    crewService.findRecord.mockResolvedValue({
      name: 'Oasis Riders',
      memberCount: 12,
    });
    requestRepo.create.mockResolvedValue({
      _id: 'invite-2',
      createdAt: new Date('2026-10-07T04:00:00.000Z'),
    });
    crewService.findCardsByIds.mockResolvedValue([
      {
        id: 'crew-1',
        name: 'Oasis Riders',
        tag: 'OASR',
        emblemId: 3,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-10482',
        leaderId: 'leader-1',
        memberCount: 12,
      },
    ]);

    const result = await service.sendInvite(client(), '1000000009');

    expect(result).toEqual({ ok: true, status: 200 });
    expect(requestRepo.create).toHaveBeenCalled();
  });

  it('rejects an invite when the target is already in this crew', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.LEADER,
    });
    userService.findUserByPlayerId.mockResolvedValue({ _id: 'user-9' });
    friendReqService.getAllFriendIds.mockResolvedValue(['user-9']);
    crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-1');

    const result = await service.sendInvite(client(), '1000000009');

    expect(result).toEqual({ ok: false, status: 400 });
    expect(requestRepo.create).not.toHaveBeenCalled();
  });

  it('keeps an invite pending when the player is still in another crew', async () => {
    requestRepo.findById.mockResolvedValue({
      _id: 'invite-1',
      crewId: 'crew-1',
      userId: 'user-1',
      kind: CrewJoinKind.INVITE,
      status: CrewJoinStatus.PENDING,
      invitedBy: 'officer-1',
    });
    crewMemberService.findCrewIdByUserId.mockResolvedValue('crew-2');

    const result = await service.respondInvite(client(), 'invite-1', true);

    expect(result).toEqual({ ok: false, status: 400 });
    expect(requestRepo.setStatus).not.toHaveBeenCalled();
    expect(crewMemberService.addMember).not.toHaveBeenCalled();
    expect(localService.translateByI18).toHaveBeenCalledWith(
      'common.LeaveCrewBeforeAcceptingInvite',
      Language.ENGLISH,
    );
  });

  it('marks invite targets as invite, invited, or already in this crew', async () => {
    crewMemberService.findByUserId.mockResolvedValue({
      crewId: 'crew-1',
      role: CrewRole.LEADER,
    });
    friendReqService.getAllFriendIds.mockResolvedValue([
      'friend-open',
      'friend-invited',
      'friend-crew',
    ]);
    userService.findIdentityByIds.mockResolvedValue([
      { userId: 'friend-open', playerId: '1000000001' },
      { userId: 'friend-invited', playerId: '1000000002' },
      { userId: 'friend-crew', playerId: '1000000003' },
    ]);
    userService.getUsersWithEqpInventory.mockResolvedValue([
      {
        id: '1000000001',
        first_name: 'Sara',
        live_status: UserLiveStatus.ONLINE,
      },
      {
        id: '1000000002',
        first_name: 'Hamad',
        live_status: UserLiveStatus.ONLINE,
      },
      {
        id: '1000000003',
        first_name: 'Tariq',
        live_status: UserLiveStatus.OFFLINE,
      },
    ]);
    crewMemberService.findByUserIds.mockResolvedValue([
      { userId: 'friend-crew', crewId: 'crew-2' },
    ]);
    crewService.findCardsByIds.mockResolvedValue([
      { id: 'crew-2', tag: 'FLCN' },
    ]);
    requestRepo.findPendingInvitesForUsers.mockResolvedValue([
      { userId: 'friend-invited' },
    ]);

    const result = await service.listInviteTargets('user-1', 'friends');

    expect(result.data).toEqual([
      expect.objectContaining({
        playerId: '1000000001',
        first_name: 'Sara',
        live_status: UserLiveStatus.ONLINE,
        inviteState: 0,
        crewTag: '',
      }),
      expect.objectContaining({
        playerId: '1000000002',
        inviteState: 1,
        crewTag: '',
      }),
      expect.objectContaining({
        playerId: '1000000003',
        inviteState: 0,
        crewTag: 'FLCN',
      }),
    ]);
    expect(result.data[0]).not.toHaveProperty('player');
    expect(result.data[0]).not.toHaveProperty('picture');
    expect(result.data[0]).not.toHaveProperty('id');
  });

  it('returns pending received invites with the leader and inviter names', async () => {
    requestRepo.findPendingForUser.mockResolvedValue([
      {
        _id: 'invite-1',
        crewId: 'crew-1',
        invitedBy: 'officer-1',
        createdAt: new Date('2026-09-30T09:10:00.000Z'),
      },
    ]);
    crewService.seasonRanks.mockResolvedValue(new Map([['crew-1', 214]]));
    crewService.findCardsByIds.mockResolvedValue([
      {
        id: 'crew-1',
        name: 'Oasis Riders',
        tag: 'OASR',
        emblemId: 3,
        visibility: CrewVisibility.PUBLIC,
        crewCode: 'CR-10482',
        leaderId: 'leader-1',
        memberCount: 12,
      },
    ]);
    userService.findFullNamesByIds.mockResolvedValue(
      new Map([
        ['leader-1', 'Aisha Al Ketbi'],
        ['officer-1', 'Zain Drift'],
      ]),
    );

    const result = await service.listInvitesReceived('user-1');

    expect(result.data).toEqual([
      {
        id: 'invite-1',
        inviteCreatedAt: new Date('2026-09-30T09:10:00.000Z'),
        crewId: 'crew-1',
        crewCode: 'CR-10482',
        crewName: 'Oasis Riders',
        emblemId: 3,
        tag: 'OASR',
        leaderName: 'Aisha Al Ketbi',
        invitedByName: 'Zain Drift',
        seasonRank: 214,
        visibility: CrewVisibility.PUBLIC,
        memberCount: 12,
        maxMembers: 30,
      },
    ]);
    expect(result.data[0]).not.toHaveProperty('leaderId');
    expect(result.data[0]).not.toHaveProperty('status');
  });
});
