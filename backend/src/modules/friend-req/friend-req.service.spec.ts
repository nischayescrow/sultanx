import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { FriendReqService } from './friend-req.service';
import { FriendReqRepository } from './repository/friend-req.repository';
import { FriendReqStatus } from './schemas/friend-req.schema';
import { UserService } from '../user/user.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { SocketService } from '../socket/socket.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

const SENDER_ID = '507f1f77bcf86cd799439011';
const RECEIVER_ID = '507f1f77bcf86cd799439012';
const RECEIVER_PLAYER_ID = '1234567890';

describe('FriendReqService.sentFriendReq', () => {
  let service: FriendReqService;

  const clientEmit = jest.fn();
  const roomEmit = jest.fn();
  const serverTo = jest.fn().mockReturnValue({ emit: roomEmit });
  const serverIn = jest.fn().mockReturnValue({
    fetchSockets: jest.fn().mockResolvedValue([{ id: 'socket-receiver' }]),
  });

  const mockClient = () =>
    ({
      id: 'socket-sender',
      data: { user: SENDER_ID },
      emit: clientEmit,
    }) as unknown as Socket;

  const mockServer = () =>
    ({
      to: serverTo,
      in: serverIn,
    }) as unknown as Server;

  const mockFriendReqRepo = {
    checkUsersRelation: jest.fn(),
    create: jest.fn(),
    getUserReceivedReqs: jest.fn(),
    getAllFriend: jest.fn(),
    countAcceptedFriends: jest.fn(),
    findById: jest.fn(),
    updateIfPending: jest.fn(),
  };

  const mockUserService = {
    findUserByPlayerId: jest.fn(),
    findByIdFullDoc: jest.fn(),
    getUserWithEqpInventory: jest.fn(),
  };

  const mockGameSettingService = {
    getUserLang: jest.fn(),
  };

  const mockPlayerInvService = {
    findByUserIdMongoDoc: jest.fn(),
  };

  const mockRedisService = {
    getConnectedUserIds: jest.fn(),
    del: jest.fn(),
    get: jest.fn(),
    set: jest.fn(),
    bumpVersionAndDelete: jest.fn(),
    setJsonIfVersion: jest.fn(),
  };

  const mockSocketService = {
    getUserRoom: jest.fn((userId: string) => `user:${userId}`),
    inspectReceiverDeliveryState: jest.fn().mockResolvedValue({
      room: `user:${RECEIVER_ID}`,
      socketsInRoom: 1,
      socketIdsInRoom: ['socket-receiver'],
      redisPresence: { socketId: 'socket-receiver', state: 'online' },
      presenceSocketConnected: true,
      deliveryStatus: 'connected',
    }),
  };

  const mockRecentPlayerService = {};
  const mockLocalService = {
    translateByI18: jest.fn((key: string, _lang?: Language, args?: Record<string, unknown>) => {
      const map: Record<string, string> = {
        'common.FriendRequestSent': 'Friend request sent successfully',
        'common.FriendRequestCreatedSuccessfully':
          'Friend request created successfully',
        'common.FriendRequestUpdatedSuccessfully':
          'Friend request updated successfully',
        'common.FriendRequestDeletedSuccessfully':
          'Friend request deleted successfully',
        'common.FriendRemovedSuccessfully': 'Friend removed successfully!',
        'common.FriendRequestReceived': `You have received a friend request from ${args?.name ?? 'a player'}.`,
        'common.FriendRequestPending': 'Friend request still pending from user',
        'common.FriendRequestAlreadyReceived':
          'User alreay sent you request, check pending requests!',
        'common.AlreadyFriends': 'User is friend already!',
        'common.FriendLimitReached':
          'You already have 200 friends. You cannot add more.',
        'common.OtherFriendLimitReached':
          'This player already has 200 friends.',
        'common.CannotFriendSelf': 'User can not send request himself!',
        'common.InvalidReceiverId': 'Invalid Receiver id!',
        'common.InvalidSenderId': 'Invalid Sender id!',
        'common.ReceiverNotFound': 'User not found!',
        'common.SomethingWentWrong': 'Something went wrong!',
        'common.APlayer': 'a player',
        'common.YourFriendReqAccepted': 'Your friend request has been accepted by',
        'common.YourFriendReqRejected': 'Your friend request has been rejected by',
        'common.FriendRequestNotFound': 'Friend Request do not found!',
        'common.CannotRespondFriendRequest':
          'You cannot respond to this friend request.',
      };
      return map[key] ?? key;
    }),
  };

  const senderDoc = {
    _id: SENDER_ID,
    playerId: '1111111111',
    firstName: 'Ada',
    lastName: 'Lovelace',
    rankText: 'Salik',
    rank: 6,
    level: 12,
    picture: 'pic.png',
  };

  const createdRequest = {
    id: 'req-1',
    senderId: SENDER_ID,
    receiverId: RECEIVER_ID,
    status: FriendReqStatus.PENDING,
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    serverTo.mockReturnValue({ emit: roomEmit });
    serverIn.mockReturnValue({
      fetchSockets: jest.fn().mockResolvedValue([{ id: 'socket-receiver' }]),
    });
    mockUserService.findUserByPlayerId.mockResolvedValue({ _id: RECEIVER_ID });
    mockUserService.findByIdFullDoc.mockResolvedValue(senderDoc);
    mockGameSettingService.getUserLang.mockResolvedValue(Language.ENGLISH);
    mockFriendReqRepo.checkUsersRelation.mockResolvedValue(null);
    mockFriendReqRepo.countAcceptedFriends.mockResolvedValue(0);
    mockFriendReqRepo.create.mockResolvedValue(createdRequest);
    mockFriendReqRepo.getUserReceivedReqs.mockResolvedValue([]);
    mockPlayerInvService.findByUserIdMongoDoc.mockResolvedValue({
      eqpAvatarFrame: 3,
      eqpNameFrame: 4,
      eqpAvatar: 7,
    });
    mockRedisService.getConnectedUserIds.mockResolvedValue([]);
    mockRedisService.del.mockResolvedValue(undefined);
    mockRedisService.get.mockReset();
    mockRedisService.get.mockResolvedValue(null);
    mockRedisService.set.mockResolvedValue(undefined);
    mockRedisService.bumpVersionAndDelete.mockResolvedValue(undefined);
    mockRedisService.setJsonIfVersion.mockResolvedValue(true);
    mockFriendReqRepo.getAllFriend.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FriendReqService,
        { provide: FriendReqRepository, useValue: mockFriendReqRepo },
        { provide: UserService, useValue: mockUserService },
        { provide: RecentPlayerService, useValue: mockRecentPlayerService },
        { provide: SocketService, useValue: mockSocketService },
        { provide: PlayerInventoryService, useValue: mockPlayerInvService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: LocalizationService, useValue: mockLocalService },
        { provide: GameSettingService, useValue: mockGameSettingService },
      ],
    }).compile();

    service = module.get<FriendReqService>(FriendReqService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('emits friend:request:received to the receiver room and success to sender', async () => {
    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(mockFriendReqRepo.create).toHaveBeenCalledWith({
      senderId: SENDER_ID,
      receiverId: RECEIVER_ID,
    });
    expect(mockRedisService.del).toHaveBeenCalledWith(
      `friendReqData:user:${SENDER_ID}`,
    );
    expect(mockRedisService.del).toHaveBeenCalledWith(
      `friendReqData:user:${RECEIVER_ID}`,
    );
    expect(mockRedisService.del).toHaveBeenCalledWith('friendReqData:req-1');
    expect(serverTo).toHaveBeenCalledWith(`user:${RECEIVER_ID}`);
    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.objectContaining({
        request: expect.objectContaining({
          id: 'req-1',
          sender: expect.objectContaining({
            id: '1111111111',
            first_name: 'Ada',
            last_name: 'Lovelace',
            equipped_avatarFrame: 3,
            equipped_nameFrame: 4,
            avatar_id: 7,
            rank_id: 6,
            level: 12,
          }),
        }),
      }),
    );
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 200,
      message: 'Friend request sent successfully',
    });
  });

  it('still emits to the receiver room when Redis presence says they are offline (the live-socket miss)', async () => {
    mockRedisService.getConnectedUserIds.mockResolvedValue([]);

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.any(Object),
    );
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 200 }),
    );
    expect(mockRedisService.getConnectedUserIds).not.toHaveBeenCalled();
  });

  it('reproduces multi-case delivery: always targets user room regardless of Redis online/offline/grace', async () => {
    const cases = [[], [RECEIVER_ID], ['someone-else']];

    for (const connected of cases) {
      jest.clearAllMocks();
      serverTo.mockReturnValue({ emit: roomEmit });
      mockUserService.findUserByPlayerId.mockResolvedValue({
        _id: RECEIVER_ID,
      });
      mockUserService.findByIdFullDoc.mockResolvedValue(senderDoc);
      mockGameSettingService.getUserLang.mockResolvedValue(Language.ENGLISH);
      mockFriendReqRepo.checkUsersRelation.mockResolvedValue(null);
      mockFriendReqRepo.create.mockResolvedValue(createdRequest);
      mockPlayerInvService.findByUserIdMongoDoc.mockResolvedValue({
        eqpAvatarFrame: 3,
        eqpNameFrame: 4,
        eqpAvatar: 7,
      });
      mockRedisService.getConnectedUserIds.mockResolvedValue(connected);

      await service.sentFriendReq(mockClient(), mockServer(), {
        receiver_id: RECEIVER_PLAYER_ID,
      });

      expect(serverTo).toHaveBeenCalledWith(`user:${RECEIVER_ID}`);
      expect(roomEmit).toHaveBeenCalledWith(
        'friend:request:received',
        expect.objectContaining({
          request: expect.objectContaining({ id: 'req-1' }),
        }),
      );
      expect(mockRedisService.getConnectedUserIds).not.toHaveBeenCalled();
    }
  });

  it('emits even when Redis reports the receiver as connected (online happy path)', async () => {
    mockRedisService.getConnectedUserIds.mockResolvedValue([RECEIVER_ID]);

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.any(Object),
    );
  });

  it('does not throw and still emits if inventory is missing (null mock)', async () => {
    mockPlayerInvService.findByUserIdMongoDoc.mockResolvedValue(null);

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.objectContaining({
        request: expect.objectContaining({
          sender: expect.objectContaining({
            equipped_avatarFrame: 0,
            equipped_nameFrame: 0,
            avatar_id: 0,
          }),
        }),
      }),
    );
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 200 }),
    );
  });

  it('still emits with default equipment when inventory is missing', async () => {
    mockPlayerInvService.findByUserIdMongoDoc.mockRejectedValue(
      new NotFoundException('Player inventory do not found!'),
    );

    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(mockFriendReqRepo.create).toHaveBeenCalled();
    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.objectContaining({
        request: expect.objectContaining({
          sender: expect.objectContaining({
            equipped_avatarFrame: 0,
            equipped_nameFrame: 0,
            avatar_id: 0,
          }),
        }),
      }),
    );
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 200 }),
    );
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('still emits when cache invalidation fails after create', async () => {
    mockRedisService.del.mockRejectedValue(new Error('redis down'));

    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(mockFriendReqRepo.create).toHaveBeenCalled();
    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.any(Object),
    );
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 200 }),
    );
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('rejects duplicate pending when Mongo unique index fires on race', async () => {
    mockFriendReqRepo.create.mockRejectedValue({ code: 11000 });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'Friend request still pending from user',
    });
  });

  it('rejects unauthenticated sender', async () => {
    const client = { data: {}, emit: clientEmit } as unknown as Socket;

    await service.sentFriendReq(client, mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 500,
      message: 'Something went wrong!',
    });
  });

  it('rejects unknown receiver playerId', async () => {
    mockUserService.findUserByPlayerId.mockRejectedValue(
      new NotFoundException('not found'),
    );

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'Invalid Receiver id!',
    });
  });

  it('rejects sending a request to yourself', async () => {
    mockUserService.findUserByPlayerId.mockResolvedValue({ _id: SENDER_ID });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'User can not send request himself!',
    });
  });

  it('rejects a send when the sender already has 200 friends', async () => {
    mockFriendReqRepo.countAcceptedFriends.mockImplementation(
      async (userId: string) => (userId === SENDER_ID ? 200 : 0),
    );

    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'You already have 200 friends. You cannot add more.',
    });
  });

  it('rejects a send when the receiver already has 200 friends', async () => {
    mockFriendReqRepo.countAcceptedFriends.mockImplementation(
      async (userId: string) => (userId === RECEIVER_ID ? 200 : 0),
    );

    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'This player already has 200 friends.',
    });
  });

  it('rejects an accept when the player already has 200 friends', async () => {
    mockFriendReqRepo.findById.mockResolvedValue({
      _id: 'req-1',
      senderId: SENDER_ID,
      receiverId: RECEIVER_ID,
      status: FriendReqStatus.PENDING,
    });
    mockFriendReqRepo.countAcceptedFriends.mockImplementation(
      async (userId: string) => (userId === RECEIVER_ID ? 200 : 0),
    );
    mockUserService.findByIdFullDoc.mockImplementation(async (id: string) => ({
      ...senderDoc,
      _id: id,
    }));

    const client = {
      id: 'socket-receiver',
      data: { user: RECEIVER_ID },
      emit: clientEmit,
    } as unknown as Socket;

    await service.friendReqAccepted(client, mockServer(), {
      requestId: 'req-1',
    });

    expect(mockFriendReqRepo.updateIfPending).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'You already have 200 friends. You cannot add more.',
    });
  });

  it('rejects an accept when the other player already has 200 friends', async () => {
    mockFriendReqRepo.findById.mockResolvedValue({
      _id: 'req-1',
      senderId: SENDER_ID,
      receiverId: RECEIVER_ID,
      status: FriendReqStatus.PENDING,
    });
    mockFriendReqRepo.countAcceptedFriends.mockImplementation(
      async (userId: string) => (userId === SENDER_ID ? 200 : 0),
    );
    mockUserService.findByIdFullDoc.mockImplementation(async (id: string) => ({
      ...senderDoc,
      _id: id,
    }));

    const client = {
      id: 'socket-receiver',
      data: { user: RECEIVER_ID },
      emit: clientEmit,
    } as unknown as Socket;

    await service.friendReqAccepted(client, mockServer(), {
      requestId: 'req-1',
    });

    expect(mockFriendReqRepo.updateIfPending).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'This player already has 200 friends.',
    });
  });

  it('rejects when users are already friends', async () => {
    mockFriendReqRepo.checkUsersRelation.mockResolvedValue({
      senderId: SENDER_ID,
      receiverId: RECEIVER_ID,
      status: FriendReqStatus.ACCEPTED,
    });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(mockFriendReqRepo.create).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 400,
        message: 'User is friend already!',
      }),
    );
  });

  it('rejects duplicate pending request from the same sender', async () => {
    mockFriendReqRepo.checkUsersRelation.mockResolvedValue({
      senderId: SENDER_ID,
      receiverId: RECEIVER_ID,
      status: FriendReqStatus.PENDING,
    });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        message: 'Friend request still pending from user',
      }),
    );
  });

  it('rejects when the receiver already sent a pending request', async () => {
    mockFriendReqRepo.checkUsersRelation.mockResolvedValue({
      senderId: RECEIVER_ID,
      receiverId: SENDER_ID,
      status: FriendReqStatus.PENDING,
    });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        message: 'User alreay sent you request, check pending requests!',
      }),
    );
  });

  it('rejects when sender profile cannot be loaded', async () => {
    mockUserService.findByIdFullDoc.mockRejectedValue(
      new NotFoundException('missing'),
    );

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'Invalid Sender id!',
    });
  });

  it('does not emit to receiver when create fails (sender gets 500)', async () => {
    mockFriendReqRepo.create.mockRejectedValue(new Error('mongo down'));

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 500,
      message: 'Something went wrong!',
    });
  });

  it('still succeeds when receiver room is empty (undelivered live emit)', async () => {
    mockSocketService.inspectReceiverDeliveryState.mockResolvedValue({
      room: `user:${RECEIVER_ID}`,
      socketsInRoom: 0,
      socketIdsInRoom: [],
      redisPresence: null,
      presenceSocketConnected: false,
      deliveryStatus: 'disconnected',
    });
    serverIn.mockReturnValue({
      fetchSockets: jest.fn().mockResolvedValue([]),
    });

    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(roomEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.any(Object),
    );
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 200,
      message: 'Friend request sent successfully',
    });
  });

  it('bumps the friend-list version for both players when a request is sent', async () => {
    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });

    expect(mockRedisService.bumpVersionAndDelete).toHaveBeenCalledWith(
      `friendReqData:user:friends:ver:${SENDER_ID}`,
      `friendReqData:user:friends:${SENDER_ID}`,
    );
    expect(mockRedisService.bumpVersionAndDelete).toHaveBeenCalledWith(
      `friendReqData:user:friends:ver:${RECEIVER_ID}`,
      `friendReqData:user:friends:${RECEIVER_ID}`,
    );
  });

  it('returns a cached friend list when the version is unchanged', async () => {
    let reads = 0;
    mockRedisService.get.mockImplementation(async () => {
      reads += 1;
      if (reads === 1) return '4';
      if (reads === 2) return JSON.stringify([RECEIVER_ID]);
      return '4';
    });

    const friends = await service.getAllFriendIds(SENDER_ID);

    expect(friends).toEqual([RECEIVER_ID]);
    expect(mockFriendReqRepo.getAllFriend).not.toHaveBeenCalled();
    expect(mockRedisService.setJsonIfVersion).not.toHaveBeenCalled();
  });

  it('ignores a cached empty friend list and does not write it back', async () => {
    mockRedisService.get.mockImplementation(async (key: string) => {
      if (String(key).includes(':ver:')) return '2';
      return JSON.stringify([]);
    });
    mockFriendReqRepo.getAllFriend.mockResolvedValue([]);

    const friends = await service.getAllFriendIds(SENDER_ID);

    expect(friends).toEqual([]);
    expect(mockFriendReqRepo.getAllFriend).toHaveBeenCalledWith(SENDER_ID);
    expect(mockRedisService.setJsonIfVersion).not.toHaveBeenCalled();
  });

  it('saves a database friend list only for the version captured before the read', async () => {
    mockRedisService.get.mockImplementation(async (key: string) => {
      if (String(key).includes(':ver:')) return '2';
      return null;
    });
    mockFriendReqRepo.getAllFriend.mockResolvedValue([RECEIVER_ID]);

    const friends = await service.getAllFriendIds(SENDER_ID);

    expect(friends).toEqual([RECEIVER_ID]);
    expect(mockRedisService.setJsonIfVersion).toHaveBeenCalledWith(
      `friendReqData:user:friends:ver:${SENDER_ID}`,
      '2',
      `friendReqData:user:friends:${SENDER_ID}`,
      [RECEIVER_ID],
    );
  });

  it('reloads friends when the cached list version changes during the read', async () => {
    let reads = 0;
    mockRedisService.get.mockImplementation(async () => {
      reads += 1;
      if (reads === 1) return '1';
      if (reads === 2) return JSON.stringify([RECEIVER_ID]);
      return '2';
    });
    mockFriendReqRepo.getAllFriend.mockResolvedValue([
      RECEIVER_ID,
      SENDER_ID,
    ]);

    const friends = await service.getAllFriendIds(SENDER_ID);

    expect(friends).toEqual([RECEIVER_ID, SENDER_ID]);
    expect(mockRedisService.setJsonIfVersion).toHaveBeenCalledWith(
      `friendReqData:user:friends:ver:${SENDER_ID}`,
      '2',
      `friendReqData:user:friends:${SENDER_ID}`,
      [RECEIVER_ID, SENDER_ID],
    );
  });
});

describe('FriendReqService.emitPendingReceivedRequests', () => {
  let service: FriendReqService;
  const clientEmit = jest.fn();

  const mockFriendReqRepo = {
    getUserReceivedReqs: jest.fn(),
  };
  const mockUserService = {
    getUserWithEqpInventory: jest.fn(),
  };
  const mockGameSettingService = {
    getUserLang: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockGameSettingService.getUserLang.mockResolvedValue(Language.ENGLISH);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        FriendReqService,
        { provide: FriendReqRepository, useValue: mockFriendReqRepo },
        { provide: UserService, useValue: mockUserService },
        { provide: RecentPlayerService, useValue: {} },
        {
          provide: SocketService,
          useValue: {
            getUserRoom: jest.fn((id: string) => `user:${id}`),
            inspectReceiverDeliveryState: jest.fn().mockResolvedValue({
              room: `user:${RECEIVER_ID}`,
              socketsInRoom: 0,
              socketIdsInRoom: [],
              redisPresence: null,
              presenceSocketConnected: false,
              deliveryStatus: 'disconnected',
            }),
          },
        },
        { provide: PlayerInventoryService, useValue: {} },
        { provide: RedisService, useValue: {} },
        {
          provide: LocalizationService,
          useValue: { translateByI18: jest.fn((k: string) => k) },
        },
        { provide: GameSettingService, useValue: mockGameSettingService },
      ],
    }).compile();

    service = module.get(FriendReqService);
  });

  it('replays pending received requests on reconnect', async () => {
    mockFriendReqRepo.getUserReceivedReqs.mockResolvedValue([
      {
        _id: 'req-pending-1',
        senderId: SENDER_ID,
        receiverId: RECEIVER_ID,
        status: FriendReqStatus.PENDING,
      },
    ]);
    mockUserService.getUserWithEqpInventory.mockResolvedValue({
      id: '1111111111',
      first_name: 'Ada',
      last_name: 'Lovelace',
      equipped_avatarFrame: 3,
      equipped_nameFrame: 4,
      rank_text: 'Salik',
      rank_id: 6,
      level: 12,
      avatar_id: 7,
      picture: 'pic.png',
    });

    const client = {
      data: { user: RECEIVER_ID },
      emit: clientEmit,
    } as unknown as Socket;

    await service.emitPendingReceivedRequests(client);

    expect(clientEmit).toHaveBeenCalledWith(
      'friend:request:received',
      expect.objectContaining({
        request: expect.objectContaining({
          id: 'req-pending-1',
          sender: expect.objectContaining({
            id: '1111111111',
            first_name: 'Ada',
          }),
        }),
      }),
    );
  });

  it('emits nothing when there are no pending received requests', async () => {
    mockFriendReqRepo.getUserReceivedReqs.mockResolvedValue([]);
    const client = {
      data: { user: RECEIVER_ID },
      emit: clientEmit,
    } as unknown as Socket;

    await service.emitPendingReceivedRequests(client);

    expect(clientEmit).not.toHaveBeenCalled();
  });
});
