import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { FriendReqService } from './friend-req.service';
import { FriendsService } from './friends.service';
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
  const mockFriendsService = {
    send: jest.fn(),
    accept: jest.fn(),
    reject: jest.fn(),
    remove: jest.fn(),
  };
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
        { provide: FriendsService, useValue: mockFriendsService },
      ],
    }).compile();

    service = module.get<FriendReqService>(FriendReqService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('socket send runs FriendsService.send and acks 200 with the legacy message', async () => {
    mockFriendsService.send.mockResolvedValue({
      data: { status: 'pending', request_id: 'req-1', player_id: RECEIVER_PLAYER_ID },
    });
    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });
    expect(mockFriendsService.send).toHaveBeenCalledWith(SENDER_ID, RECEIVER_PLAYER_ID);
    expect(result).toEqual({ ok: true, status: 200 });
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 200,
      message: 'Friend request sent successfully',
      friends: false,
    });
  });

  it('maps an M10 code with a legacy key to the old localized message', async () => {
    mockFriendsService.send.mockRejectedValue(
      new ConflictException({ code: 'ALREADY_FRIENDS', message: 'x' }),
    );
    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });
    expect(result).toEqual({ ok: false, status: 400 });
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      message: 'User is friend already!',
      code: 'ALREADY_FRIENDS',
    });
  });

  it('sends new M10 codes (pending caps) with their English message', async () => {
    mockFriendsService.send.mockRejectedValue(
      new ConflictException({
        code: 'PENDING_OUT_FULL',
        message: 'You have 50 pending requests. Cancel one to send more.',
      }),
    );
    await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 400,
      code: 'PENDING_OUT_FULL',
      message: 'You have 50 pending requests. Cancel one to send more.',
    });
  });

  it('turns unexpected failures into the legacy 500 message', async () => {
    mockFriendsService.send.mockRejectedValue(new Error('boom'));
    const result = await service.sentFriendReq(mockClient(), mockServer(), {
      receiver_id: RECEIVER_PLAYER_ID,
    });
    expect(result).toEqual({ ok: false, status: 500 });
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 500,
      message: 'Something went wrong!',
    });
  });

  it('socket reject is silent: nothing is sent to the sender', async () => {
    mockFriendsService.reject.mockResolvedValue({ data: { rejected: true } });
    await service.friendReqRejected(mockClient(), mockServer(), {
      requestId: 'req-1',
    });
    expect(mockFriendsService.reject).toHaveBeenCalledWith(SENDER_ID, 'req-1');
    expect(roomEmit).not.toHaveBeenCalled();
    expect(clientEmit).not.toHaveBeenCalled();
  });

  it('socket accept by the wrong player reports 403 FRIEND_REQUEST_FORBIDDEN', async () => {
    mockFriendsService.accept.mockRejectedValue(
      new ForbiddenException({ code: 'FRIEND_REQUEST_FORBIDDEN', message: 'x' }),
    );
    await service.friendReqAccepted(mockClient(), mockServer(), {
      requestId: 'req-1',
    });
    expect(clientEmit).toHaveBeenCalledWith('message', {
      status: 403,
      message: 'You cannot respond to this friend request.',
      code: 'FRIEND_REQUEST_FORBIDDEN',
    });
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
        { provide: FriendsService, useValue: {} },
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
