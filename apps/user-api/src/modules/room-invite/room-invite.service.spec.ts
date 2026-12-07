import { Test, TestingModule } from '@nestjs/testing';
import { RoomInviteService } from './room-invite.service';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import { SocketService } from '../socket/socket.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { UserAccStatus } from '../user/schemas/user.schema';
import { Socket } from 'socket.io';

describe('RoomInviteService', () => {
  let service: RoomInviteService;

  const mockRedis = {
    set: jest.fn(),
    get: jest.fn(),
    getdel: jest.fn(),
    del: jest.fn(),
  };

  const mockUserService = {
    findAccStatusById: jest.fn(),
    findStatusByPlayerId: jest.fn(),
    findByIdFullDoc: jest.fn(),
  };

  const mockSocketService = {
    inspectReceiverDeliveryState: jest.fn(),
    getUserRoom: jest.fn((id: string) => `user:${id}`),
  };

  const mockPlayerInv = {
    findByUserIdMongoDoc: jest.fn(),
  };

  const mockLocal = {
    translateByI18: jest.fn((_key: string) => 'has accepted match invitation'),
  };

  const mockGameSetting = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };

  const mockFriendReq = {
    getAllFriendIds: jest.fn().mockResolvedValue(['receiverMongo']),
  };

  const mockRecentPlayer = {
    findByRecentPlayerId: jest.fn().mockResolvedValue(undefined),
  };

  const server = {
    to: jest.fn().mockReturnValue({ emit: jest.fn() }),
  } as any;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockUserService.findAccStatusById.mockResolvedValue(UserAccStatus.ACTIVE);
    mockUserService.findStatusByPlayerId.mockResolvedValue({
      id: 'receiverMongo',
      accStatus: UserAccStatus.ACTIVE,
    });
    mockFriendReq.getAllFriendIds.mockResolvedValue(['receiverMongo']);
    mockRecentPlayer.findByRecentPlayerId.mockResolvedValue(undefined);
    mockLocal.translateByI18.mockImplementation((key: string) => {
      if (key === 'common.ReceiverNotOnline') return 'User is not online';
      if (key === 'common.YourMatchInviteAccepted') {
        return 'has accepted match invitation';
      }
      if (key === 'common.YourMatchInviteRejected') {
        return 'has rejected match invitation';
      }
      if (key === 'common.MatchInviteSent') {
        return 'Match invitation sent successfully';
      }
      if (key === 'common.MatchInviteReceived') {
        return 'You have recevied the Match Invitation';
      }
      if (key === 'common.APlayer') return 'A player';
      if (key === 'common.InvalidReceiverId') return 'Invalid Receiver id!';
      if (key === 'common.InvalidSenderId') return 'Invalid Sender id!';
      if (key === 'common.ReceiverNotFound') return 'Receiver do not found!';
      if (key === 'common.CannotInviteSelf') {
        return 'User can not send invitation himself!';
      }
      if (key === 'common.CanOnlyInviteFriendOrRecent') {
        return 'You can only invite friends or recent players.';
      }
      if (key === 'common.MatchInviteNotFound') {
        return 'Match invitation not found or expired!';
      }
      if (key === 'common.CannotRespondMatchInvite') {
        return 'You cannot respond to this match invitation.';
      }
      if (key === 'common.AccountBlocked') return 'This account is blocked.';
      if (key === 'common.SomethingWentWrong') return 'Something went wrong!';
      return key;
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RoomInviteService,
        { provide: RedisService, useValue: mockRedis },
        { provide: UserService, useValue: mockUserService },
        { provide: SocketService, useValue: mockSocketService },
        { provide: PlayerInventoryService, useValue: mockPlayerInv },
        { provide: LocalizationService, useValue: mockLocal },
        { provide: GameSettingService, useValue: mockGameSetting },
        { provide: FriendReqService, useValue: mockFriendReq },
        { provide: RecentPlayerService, useValue: mockRecentPlayer },
      ],
    }).compile();

    service = module.get(RoomInviteService);
  });

  it('rejects send when receiver is offline', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;

    mockSocketService.inspectReceiverDeliveryState.mockResolvedValue({
      socketsInRoom: 0,
      deliveryStatus: 'disconnected',
    });

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 400,
        code: 'RECEIVER_OFFLINE',
        message: 'User is not online',
      }),
    );
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('stores invite in Redis and emits room:invite:received when online', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    const roomEmit = jest.fn();
    server.to.mockReturnValue({ emit: roomEmit });

    mockSocketService.inspectReceiverDeliveryState.mockResolvedValue({
      socketsInRoom: 1,
      deliveryStatus: 'connected',
    });
    mockUserService.findByIdFullDoc.mockResolvedValue({
      _id: 'senderMongo',
      playerId: '1111111111',
      firstName: 'Alice',
      lastName: 'S',
      rankText: 'Gold',
      rank: 2,
      level: 10,
      picture: null,
    });
    mockPlayerInv.findByUserIdMongoDoc.mockResolvedValue({
      eqpAvatarFrame: 1,
      eqpNameFrame: 2,
      eqpAvatar: 3,
    });

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    });

    expect(result).toEqual({ ok: true, status: 200 });
    expect(mockRedis.set).toHaveBeenCalledWith(
      expect.stringMatching(/^roomInvite:/),
      expect.objectContaining({
        room_id: '4821',
        mode_type: 1,
        max_players: 5,
        has_password: true,
        senderId: 'senderMongo',
        receiverId: 'receiverMongo',
      }),
      300,
    );
    expect(server.to).toHaveBeenCalledWith('user:receiverMongo');
    expect(roomEmit).toHaveBeenCalledWith(
      'room:invite:received',
      expect.objectContaining({
        message: 'You have recevied the Match Invitation',
        invite: expect.objectContaining({
          room_id: '4821',
          mode_type: 1,
          max_players: 5,
          has_password: true,
          sender: expect.objectContaining({ id: '1111111111' }),
        }),
      }),
    );
  });

  it('notifies sender on accept and deletes Redis invite', async () => {
    const client = {
      data: { user: 'receiverMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    const roomEmit = jest.fn();
    server.to.mockReturnValue({ emit: roomEmit });

    const storedInvite = JSON.stringify({
      id: 'inv1',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: false,
      senderId: 'senderMongo',
      receiverId: 'receiverMongo',
      createdAt: new Date().toISOString(),
    });
    mockRedis.get.mockResolvedValue(storedInvite);
    mockRedis.getdel.mockResolvedValue(storedInvite);
    mockUserService.findByIdFullDoc.mockResolvedValue({
      _id: 'receiverMongo',
      firstName: 'Bob',
      lastName: 'T',
    });

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'inv1',
      accepted: true,
    });

    expect(result).toEqual({ ok: true, status: 200 });
    expect(mockRedis.getdel).toHaveBeenCalledWith('roomInvite:inv1');
    expect(mockRedis.del).not.toHaveBeenCalled();
    expect(server.to).toHaveBeenCalledWith('user:senderMongo');
    expect(roomEmit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 200,
        message: 'Bob T has accepted match invitation',
      }),
    );
  });

  it('rejects respond when invite missing', async () => {
    const client = {
      data: { user: 'receiverMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockRedis.get.mockResolvedValue(null);

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'missing',
      accepted: false,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(mockRedis.getdel).not.toHaveBeenCalled();
    expect(mockRedis.del).not.toHaveBeenCalled();
  });

  it('rejects send when receiver is neither friend nor recent player', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;

    mockUserService.findStatusByPlayerId.mockResolvedValue({
      id: 'strangerMongo',
      accStatus: UserAccStatus.ACTIVE,
    });
    mockFriendReq.getAllFriendIds.mockResolvedValue([]);
    mockRecentPlayer.findByRecentPlayerId.mockResolvedValue(undefined);

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '9999999999',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: false,
    });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 403,
        code: 'INVITE_NOT_ALLOWED',
        message: 'You can only invite friends or recent players.',
      }),
    );
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(mockSocketService.inspectReceiverDeliveryState).not.toHaveBeenCalled();
  });

  it('allows send when receiver is a recent player (not friend)', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    const roomEmit = jest.fn();
    server.to.mockReturnValue({ emit: roomEmit });

    mockFriendReq.getAllFriendIds.mockResolvedValue([]);
    mockRecentPlayer.findByRecentPlayerId.mockResolvedValue({
      _id: 'recent1',
    });
    mockSocketService.inspectReceiverDeliveryState.mockResolvedValue({
      socketsInRoom: 1,
      deliveryStatus: 'connected',
    });
    mockUserService.findByIdFullDoc.mockResolvedValue({
      _id: 'senderMongo',
      playerId: '1111111111',
      firstName: 'Alice',
      lastName: 'S',
      rankText: 'Gold',
      rank: 2,
      level: 10,
      picture: null,
    });
    mockPlayerInv.findByUserIdMongoDoc.mockResolvedValue({
      eqpAvatarFrame: 1,
      eqpNameFrame: 2,
      eqpAvatar: 3,
    });

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    });

    expect(result).toEqual({ ok: true, status: 200 });
    expect(mockRedis.set).toHaveBeenCalled();
  });

  it('rejects send when receiver playerId is invalid', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockUserService.findStatusByPlayerId.mockResolvedValue(null);

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: false,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('rejects send when the sender is blocked and does not store an invite', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockUserService.findAccStatusById.mockResolvedValue(UserAccStatus.BLOCKED);

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: false,
    });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 403,
        code: 'ACCOUNT_BLOCKED',
        message: 'This account is blocked.',
      }),
    );
    expect(mockUserService.findStatusByPlayerId).not.toHaveBeenCalled();
    expect(mockRedis.set).not.toHaveBeenCalled();
  });

  it('rejects send when the receiver is blocked and does not store an invite', async () => {
    const client = {
      data: { user: 'senderMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockUserService.findStatusByPlayerId.mockResolvedValue({
      id: 'receiverMongo',
      accStatus: UserAccStatus.BLOCKED,
    });

    const result = await service.sendRoomInvite(client, server, {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: false,
    });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(mockRedis.set).not.toHaveBeenCalled();
    expect(mockSocketService.inspectReceiverDeliveryState).not.toHaveBeenCalled();
  });

  it('rejects respond from a blocked player and leaves the invite', async () => {
    const client = {
      data: { user: 'receiverMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockUserService.findAccStatusById.mockResolvedValue(UserAccStatus.BLOCKED);

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'inv1',
      accepted: true,
    });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(mockRedis.get).not.toHaveBeenCalled();
    expect(mockRedis.getdel).not.toHaveBeenCalled();
  });

  it('does not delete the invite when a different user responds', async () => {
    const client = {
      data: { user: 'otherMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockRedis.get.mockResolvedValue(
      JSON.stringify({
        id: 'inv1',
        room_id: '4821',
        senderId: 'senderMongo',
        receiverId: 'receiverMongo',
      }),
    );

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'inv1',
      accepted: true,
    });

    expect(result).toEqual({ ok: false, status: 403 });
    expect(mockRedis.getdel).not.toHaveBeenCalled();
  });

  it('does not notify the sender when another response already claimed the invite', async () => {
    const client = {
      data: { user: 'receiverMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    const roomEmit = jest.fn();
    server.to.mockReturnValue({ emit: roomEmit });
    mockRedis.get.mockResolvedValue(
      JSON.stringify({
        id: 'inv1',
        room_id: '4821',
        senderId: 'senderMongo',
        receiverId: 'receiverMongo',
      }),
    );
    mockRedis.getdel.mockResolvedValue(null);
    mockUserService.findByIdFullDoc.mockResolvedValue({
      _id: 'receiverMongo',
      firstName: 'Bob',
      lastName: 'T',
    });

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'inv1',
      accepted: true,
    });

    expect(result).toEqual({ ok: false, status: 400 });
    expect(mockRedis.getdel).toHaveBeenCalledWith('roomInvite:inv1');
    expect(roomEmit).not.toHaveBeenCalled();
  });

  it('leaves the invite in place when the receiver profile cannot be loaded', async () => {
    const client = {
      data: { user: 'receiverMongo' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockRedis.get.mockResolvedValue(
      JSON.stringify({
        id: 'inv1',
        senderId: 'senderMongo',
        receiverId: 'receiverMongo',
      }),
    );
    mockUserService.findByIdFullDoc.mockRejectedValue(new Error('db down'));

    const result = await service.respondRoomInvite(client, server, {
      invite_id: 'inv1',
      accepted: false,
    });

    expect(result).toEqual({ ok: false, status: 500 });
    expect(mockRedis.getdel).not.toHaveBeenCalled();
  });
});
