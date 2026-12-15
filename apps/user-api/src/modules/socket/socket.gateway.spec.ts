import { Test, TestingModule } from '@nestjs/testing';
import { SocketGateway } from './socket.gateway';
import { SocketService } from './socket.service';
import { FriendReqService } from '../friend-req/friend-req.service';
import { RoomInviteService } from '../room-invite/room-invite.service';
import { CrewJoinRequestService } from '../crew-join-request/crew-join-request.service';
import { RedisService } from '../redis/redis.service';
import { Socket } from 'socket.io';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

describe('SocketGateway', () => {
  let gateway: SocketGateway;

  const mockSocketService = {
    verifyClientAuth: jest.fn(),
    authenticateClient: jest.fn(),
    registerConnection: jest.fn(),
    unregisterConnection: jest.fn(),
    checkUnderMaintainanceStatus: jest.fn(),
    emitOnlineFriendSnapshot: jest.fn(),
    emitCrewMembersSnapshot: jest.fn(),
    setPlayerLiveStatus: jest.fn(),
  };

  const mockFriendService = {
    sentFriendReq: jest.fn(),
    friendReqAccepted: jest.fn(),
    friendReqRejected: jest.fn(),
    getFriendListReq: jest.fn(),
  };

  const mockRoomInviteService = {
    sendRoomInvite: jest.fn(),
    respondRoomInvite: jest.fn(),
  };

  const mockCrewJoinRequestService = {
    sendJoinRequest: jest.fn(),
    respondJoinRequest: jest.fn(),
    sendInvite: jest.fn(),
    respondInvite: jest.fn(),
  };

  const mockRedisService = {
    checkRateLimit: jest.fn(),
  };

  const mockLocalService = {
    translateByI18: jest.fn((key: string) => {
      if (key === 'common.Unauthorized') return 'Unauthorized request!';
      if (key === 'common.RateLimited')
        return 'Too many requests. Please try again later.';
      if (key === 'common.InvalidSocketPayload')
        return 'Invalid socket payload.';
      return key;
    }),
  };

  const mockGameSetting = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    mockRedisService.checkRateLimit.mockResolvedValue(true);
    mockFriendService.sentFriendReq.mockResolvedValue({ ok: true, status: 200 });
    mockRoomInviteService.sendRoomInvite.mockResolvedValue({
      ok: true,
      status: 200,
    });
    mockRoomInviteService.respondRoomInvite.mockResolvedValue({
      ok: true,
      status: 200,
    });
    mockGameSetting.getUserLang.mockResolvedValue(Language.ENGLISH);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SocketGateway,
        { provide: SocketService, useValue: mockSocketService },
        { provide: FriendReqService, useValue: mockFriendService },
        { provide: RoomInviteService, useValue: mockRoomInviteService },
        {
          provide: CrewJoinRequestService,
          useValue: mockCrewJoinRequestService,
        },
        { provide: RedisService, useValue: mockRedisService },
        { provide: LocalizationService, useValue: mockLocalService },
        { provide: GameSettingService, useValue: mockGameSetting },
      ],
    }).compile();

    gateway = module.get<SocketGateway>(SocketGateway);
    gateway.server = { emit: jest.fn() } as any;
  });

  it('should be defined', () => {
    expect(gateway).toBeDefined();
  });

  it('afterInit registers auth middleware that sets client.data.user', async () => {
    const use = jest.fn();
    const server = { use } as unknown as import('socket.io').Server;
    mockSocketService.verifyClientAuth.mockResolvedValue({
      userId: 'u1',
      sessionId: 's1',
    });

    gateway.afterInit(server);

    expect(use).toHaveBeenCalledTimes(1);
    const middleware = use.mock.calls[0][0] as (
      socket: Socket,
      next: (err?: Error) => void,
    ) => Promise<void>;

    const socket = { data: {}, emit: jest.fn() } as unknown as Socket;
    const next = jest.fn();
    await middleware(socket, next);

    expect(mockSocketService.verifyClientAuth).toHaveBeenCalledWith(socket);
    expect(socket.data.user).toBe('u1');
    expect(socket.data.session).toBe('s1');
    expect(next).toHaveBeenCalledWith();
  });

  it('afterInit middleware rejects when auth fails', async () => {
    const use = jest.fn();
    const server = { use } as unknown as import('socket.io').Server;
    mockSocketService.verifyClientAuth.mockResolvedValue({
      errorMessage: 'Unauthorized request!',
    });

    gateway.afterInit(server);
    const middleware = use.mock.calls[0][0] as (
      socket: Socket,
      next: (err?: Error) => void,
    ) => Promise<void>;

    const socket = { data: {}, emit: jest.fn() } as unknown as Socket;
    const next = jest.fn();
    await middleware(socket, next);

    expect(socket.emit).toHaveBeenCalledWith('message', {
      status: 401,
      message: 'Unauthorized request!',
    });
    expect(next).toHaveBeenCalledWith(expect.any(Error));
    expect(socket.data.user).toBeUndefined();
  });

  it('afterInit middleware: a replaced session gets its code in the message and the connect error', async () => {
    const use = jest.fn();
    mockSocketService.verifyClientAuth.mockResolvedValue({
      errorMessage: 'No active session, please login again!',
      code: 'SESSION_REPLACED',
    });

    gateway.afterInit({ use } as unknown as import('socket.io').Server);
    const middleware = use.mock.calls[0][0] as (
      socket: Socket,
      next: (err?: Error) => void,
    ) => Promise<void>;
    const socket = { data: {}, emit: jest.fn() } as unknown as Socket;
    const next = jest.fn();
    await middleware(socket, next);

    expect(socket.emit).toHaveBeenCalledWith('message', {
      status: 401,
      message: 'No active session, please login again!',
      code: 'SESSION_REPLACED',
    });
    const err = next.mock.calls[0][0] as Error & { data?: unknown };
    expect(err.message).toBe('Unauthorized'); // what shipped clients match on
    expect(err.data).toEqual({ status: 401, code: 'SESSION_REPLACED' });
  });

  it('handleConnection registers using middleware-set user', async () => {
    const client = {
      id: 'c1',
      data: { user: 'u1' },
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as unknown as Socket;

    await gateway.handleConnection(client);

    expect(mockSocketService.registerConnection).toHaveBeenCalledWith(
      client,
      'u1',
    );
  });

  it('handleConnection does not reject when register fails; disconnects the client', async () => {
    const client = {
      id: 'c1',
      data: { user: 'u1' },
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as unknown as Socket;
    mockSocketService.registerConnection.mockRejectedValueOnce(
      new Error('redis down'),
    );

    await expect(gateway.handleConnection(client)).resolves.toBeUndefined();

    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 500 }),
    );
    expect(client.disconnect).toHaveBeenCalled();
  });

  it('handleConnection skips register when user missing', async () => {
    const client = {
      id: 'c1',
      data: {},
      emit: jest.fn(),
      disconnect: jest.fn(),
    } as unknown as Socket;

    await gateway.handleConnection(client);

    expect(mockSocketService.registerConnection).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith('message', {
      status: 401,
      message: 'Unauthorized request!',
    });
    expect(client.disconnect).toHaveBeenCalled();
  });

  it('undermaintainance:get-status rejects unauthenticated clients', async () => {
    const client = {
      id: 'c1',
      data: {},
      emit: jest.fn(),
    } as unknown as Socket;

    const result = await gateway.checkMaintainanceStatus(client, {
      version: '1.0.0',
    });

    expect(result).toEqual({ ok: false, status: 401 });
    expect(
      mockSocketService.checkUnderMaintainanceStatus,
    ).not.toHaveBeenCalled();
  });

  it('handleDisconnect delegates unregister', async () => {
    const client = { id: 'c1', data: {} } as Socket;

    await gateway.handleDisconnect(client);

    expect(mockSocketService.unregisterConnection).toHaveBeenCalledWith(client);
  });

  it('friend:request:send delegates to FriendReqService', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;
    const payload = {
      receiver_id: '1234567890',
    };

    const result = await gateway.sentFriendReq(client, payload);

    expect(mockFriendService.sentFriendReq).toHaveBeenCalledWith(
      client,
      gateway.server,
      payload,
    );
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('friend:request:send returns ok:false when service rejects duplicate', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;

    mockFriendService.sentFriendReq.mockResolvedValue({
      ok: false,
      status: 400,
    });

    const result = await gateway.sentFriendReq(client, {
      receiver_id: '1234567890',
    });

    expect(mockFriendService.sentFriendReq).toHaveBeenCalled();
    expect(result).toEqual({ ok: false, status: 400 });
  });

  it('friend:request:send fails loudly when socket server is missing (no silent skip)', async () => {
    gateway.server = null;
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;

    await expect(
      gateway.sentFriendReq(client, { receiver_id: '1234567890' }),
    ).rejects.toThrow('Socket server not found!');
    expect(mockFriendService.sentFriendReq).not.toHaveBeenCalled();
  });

  it('friend:request:send rejects invalid payloads', async () => {
    const client = {
      id: 'c1',
      data: { user: 'u1' },
      emit: jest.fn(),
    } as unknown as Socket;

    const result = await gateway.sentFriendReq(client, {
      receiver_id: 'bad-id',
    });

    expect(result).toEqual({ ok: false });
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({
        status: 400,
        code: 'INVALID_SOCKET_PAYLOAD',
      }),
    );
    expect(mockFriendService.sentFriendReq).not.toHaveBeenCalled();
  });

  it('friend:online:get emits a fresh snapshot', async () => {
    const client = {
      id: 'c1',
      data: { user: 'u1' },
      emit: jest.fn(),
    } as unknown as Socket;

    const result = await gateway.getOnlineFriends(client);

    expect(mockSocketService.emitOnlineFriendSnapshot).toHaveBeenCalledWith(
      client,
    );
    expect(result).toEqual({ ok: true });
  });

  it('friend:online:get rate limits noisy clients', async () => {
    const client = {
      id: 'c1',
      data: { user: 'u1' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockRedisService.checkRateLimit.mockResolvedValue(false);

    const result = await gateway.getOnlineFriends(client);

    expect(result).toEqual({ ok: false });
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 429, code: 'RATE_LIMITED' }),
    );
    expect(mockSocketService.emitOnlineFriendSnapshot).not.toHaveBeenCalled();
  });

  it('room:invite:send delegates to RoomInviteService', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;
    const payload = {
      receiver_id: '1234567890',
      room_id: '4821',
      mode_type: 1,
      max_players: 5,
      has_password: true,
    };

    const result = await gateway.sendRoomInvite(client, payload);

    expect(mockRoomInviteService.sendRoomInvite).toHaveBeenCalledWith(
      client,
      gateway.server,
      payload,
    );
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('room:invite:respond delegates to RoomInviteService', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;
    const payload = { invite_id: 'abc123', accepted: true };

    const result = await gateway.respondRoomInvite(client, payload);

    expect(mockRoomInviteService.respondRoomInvite).toHaveBeenCalledWith(
      client,
      gateway.server,
      payload,
    );
    expect(result).toEqual({ ok: true, status: 200 });
  });

  it('player:status:set delegates to SocketService', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;
    mockSocketService.setPlayerLiveStatus.mockResolvedValue(true);

    const result = await gateway.setPlayerStatus(client, {
      live_status: 3,
      room_id: '2822',
    });

    expect(mockSocketService.setPlayerLiveStatus).toHaveBeenCalledWith(
      client,
      3,
    );
    expect(result).toEqual({ ok: true });
  });

  it('player:status:set rejects invalid payload', async () => {
    const client = {
      id: 'c1',
      data: { user: '507f1f77bcf86cd799439011' },
      emit: jest.fn(),
    } as unknown as Socket;

    const result = await gateway.setPlayerStatus(client, {
      live_status: 0,
    });

    expect(result).toEqual({ ok: false });
    expect(mockSocketService.setPlayerLiveStatus).not.toHaveBeenCalled();
    expect(client.emit).toHaveBeenCalledWith(
      'message',
      expect.objectContaining({ status: 400, code: 'INVALID_SOCKET_PAYLOAD' }),
    );
  });
});
