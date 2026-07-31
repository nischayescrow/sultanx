import { Test, TestingModule } from '@nestjs/testing';
import { InternalServerErrorException } from '@nestjs/common';
import { SocketService } from './socket.service';
import { SocketGateway } from './socket.gateway';
import { ClientConfigService } from '../client-config/client-config.service';
import { RedisService } from '../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { AuthService } from '../auth/auth.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { Socket } from 'socket.io';
import { FriendReqService } from '../friend-req/friend-req.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { PresenceState } from '../redis/presence.constants';

describe('SocketService', () => {
  let service: SocketService;

  const mockClient = () =>
    ({
      id: 'socket-1',
      data: {} as Record<string, unknown>,
      handshake: { auth: {}, headers: {} },
      emit: jest.fn(),
      disconnect: jest.fn(),
      join: jest.fn(),
    }) as unknown as Socket;

  const mockGateway = {
    server: {
      emit: jest.fn(),
      to: jest.fn().mockReturnThis(),
      in: jest.fn().mockReturnThis(),
      except: jest.fn().mockReturnThis(),
      disconnectSockets: jest.fn(),
    },
  };

  const mockTokenService = {
    verifyAccessToken: jest.fn(),
  };

  const mockAuthService = {
    verifySession: jest.fn(),
  };

  const mockRedisService = {
    registerPresence: jest.fn(),
    beginPresenceGrace: jest.fn(),
    refreshPresenceLease: jest.fn(),
    finalizePresenceOffline: jest.fn(),
    getPresenceOwner: jest.fn(),
    getConnectedUserIds: jest.fn(),
    listDuePresenceDeadlines: jest.fn(),
    removePresenceDeadline: jest.fn(),
    exists: jest.fn(),
    incr: jest.fn(),
  };

  const mockUserService = {
    updateById: jest.fn(),
  };

  const mockFriendReqService = {
    getAllFriendIds: jest.fn(),
    getFriendPresenceProfiles: jest.fn(),
    groupUserIdsByLanguage: jest.fn(),
    getPresenceProfile: jest.fn(),
  };

  const mockClientConfigService = {
    findByVersion: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    mockRedisService.registerPresence.mockResolvedValue({
      previousSocketId: null,
      previousState: null,
      shouldAnnounceOnline: true,
    });
    mockRedisService.beginPresenceGrace.mockResolvedValue(true);
    mockRedisService.refreshPresenceLease.mockResolvedValue(true);
    mockRedisService.finalizePresenceOffline.mockResolvedValue(true);
    mockRedisService.getConnectedUserIds.mockResolvedValue([]);
    mockRedisService.listDuePresenceDeadlines.mockResolvedValue([]);
    mockRedisService.incr.mockResolvedValue(1);
    mockUserService.updateById.mockResolvedValue({});
    mockFriendReqService.getAllFriendIds.mockResolvedValue([]);
    mockFriendReqService.getFriendPresenceProfiles.mockResolvedValue([]);
    mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(new Map());

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SocketService,
        { provide: SocketGateway, useValue: mockGateway },
        { provide: ClientConfigService, useValue: mockClientConfigService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: TokenService, useValue: mockTokenService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: UserService, useValue: mockUserService },
        { provide: FriendReqService, useValue: mockFriendReqService },
      ],
    }).compile();

    service = module.get<SocketService>(SocketService);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('authenticateClient', () => {
    it('rejects when token is missing', async () => {
      const client = mockClient();

      const result = await service.authenticateClient(client);

      expect(result).toBeNull();
      expect(client.emit).toHaveBeenCalledWith('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      expect(client.disconnect).toHaveBeenCalled();
    });

    it('rejects when token payload is invalid', async () => {
      const client = mockClient();
      (client.handshake as any).auth = { token: 'bad-token' };
      mockTokenService.verifyAccessToken.mockResolvedValue(null);

      const result = await service.authenticateClient(client);

      expect(result).toBeNull();
      expect(client.disconnect).toHaveBeenCalled();
    });

    it('rejects when session is invalid', async () => {
      const client = mockClient();
      (client.handshake as any).auth = { token: 'token' };
      mockTokenService.verifyAccessToken.mockResolvedValue({
        session_id: 's1',
        user_id: 'u1',
      });
      mockAuthService.verifySession.mockResolvedValue(null);

      const result = await service.authenticateClient(client);

      expect(result).toBeNull();
      expect(client.emit).toHaveBeenCalledWith('message', {
        status: 401,
        message: 'No active session, please login again!',
      });
    });

    it('returns user id when auth succeeds', async () => {
      const client = mockClient();
      (client.handshake as any).auth = { token: 'token' };
      mockTokenService.verifyAccessToken.mockResolvedValue({
        session_id: 's1',
        user_id: 'u1',
      });
      mockAuthService.verifySession.mockResolvedValue({
        session: 's1',
        user: 'u1',
      });

      const result = await service.authenticateClient(client);

      expect(result).toBe('u1');
      expect(client.disconnect).not.toHaveBeenCalled();
    });
  });

  describe('registerConnection', () => {
    it('registers presence, joins room, marks online, and emits snapshot', async () => {
      const client = mockClient();

      await service.registerConnection(client, 'u1');

      expect(client.data.user).toBe('u1');
      expect(mockRedisService.registerPresence).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );
      expect(client.join).toHaveBeenCalledWith('user:u1');
      expect(mockUserService.updateById).toHaveBeenCalledWith('u1', {
        liveStatus: UserLiveStatus.ONLINE,
      });
      expect(client.emit).toHaveBeenCalledWith('message', { status: 202 });
      expect(client.emit).toHaveBeenCalledWith('friend:online:snapshot', {
        version: 1,
        onlineCount: 0,
        totalFriends: 0,
        friends: [],
      });
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u1',
      );
    });

    it('evicts the exact previous socket id', async () => {
      const client = mockClient();
      mockRedisService.registerPresence.mockResolvedValue({
        previousSocketId: 'old-socket',
        previousState: PresenceState.ONLINE,
        shouldAnnounceOnline: false,
      });

      await service.registerConnection(client, 'u1');

      expect(mockGateway.server.in).toHaveBeenCalledWith('old-socket');
      expect(mockGateway.server.disconnectSockets).toHaveBeenCalledWith(true);
      expect(mockGateway.server.emit).not.toHaveBeenCalledWith(
        'friend:presence:changed',
        expect.anything(),
      );
    });

    it('never evicts sockets when this socket already owns presence', async () => {
      const client = mockClient();
      mockRedisService.registerPresence.mockResolvedValue({
        previousSocketId: 'socket-1',
        previousState: PresenceState.ONLINE,
        shouldAnnounceOnline: false,
      });

      await service.registerConnection(client, 'u1');

      expect(mockGateway.server.disconnectSockets).not.toHaveBeenCalled();
    });

    it('skips online fanout when reconnecting during grace', async () => {
      const client = mockClient();
      mockRedisService.registerPresence.mockResolvedValue({
        previousSocketId: null,
        previousState: PresenceState.GRACE,
        shouldAnnounceOnline: false,
      });
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);

      await service.registerConnection(client, 'u1');

      expect(client.emit).toHaveBeenCalledWith(
        'friend:online:snapshot',
        expect.anything(),
      );
      expect(mockGateway.server.emit).not.toHaveBeenCalledWith(
        'friend:presence:changed',
        expect.anything(),
      );
    });
  });

  describe('unregisterConnection', () => {
    it('enters grace without emitting offline', async () => {
      const client = mockClient();
      client.data.user = 'u1';

      await service.unregisterConnection(client);

      expect(mockRedisService.beginPresenceGrace).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );
      expect(mockUserService.updateById).not.toHaveBeenCalled();
      expect(mockGateway.server.emit).not.toHaveBeenCalledWith(
        'friend:presence:changed',
        expect.anything(),
      );
      expect(client.data.user).toBeUndefined();
    });

    it('does not start grace when ownership was already lost', async () => {
      const client = mockClient();
      client.data.user = 'u1';
      mockRedisService.beginPresenceGrace.mockResolvedValue(false);

      await service.unregisterConnection(client);

      expect(mockUserService.updateById).not.toHaveBeenCalled();
    });
  });

  describe('finalizeLogoutPresence', () => {
    it('finalizes offline, emits delta, then disconnects', async () => {
      mockRedisService.getPresenceOwner.mockResolvedValue({
        socketId: 'socket-1',
        state: PresenceState.ONLINE,
      });
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(
        new Map([[Language.ENGLISH, ['u2']]]),
      );
      mockRedisService.incr.mockResolvedValue(7);

      await service.finalizeLogoutPresence('u1');

      expect(mockRedisService.finalizePresenceOffline).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 7,
          online: false,
          friend: { id: 'u1' },
        },
      );
      expect(mockGateway.server.in).toHaveBeenCalledWith('socket-1');
      expect(mockGateway.server.in).toHaveBeenCalledWith('user:u1');
    });
  });

  describe('processExpiredPresenceDeadlines', () => {
    it('finalizes grace deadlines and emits offline', async () => {
      mockRedisService.listDuePresenceDeadlines.mockResolvedValue([
        { userId: 'u1', socketId: 'socket-1', kind: 'grace' },
      ]);
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(
        new Map([[Language.ENGLISH, ['u2']]]),
      );
      mockRedisService.incr.mockResolvedValue(8);

      await service.processExpiredPresenceDeadlines();

      expect(mockRedisService.finalizePresenceOffline).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 8,
          online: false,
          friend: { id: 'u1' },
        },
      );
    });
  });

  describe('emitOnlineFriendSnapshot', () => {
    it('includes only Redis-connected friends and normalizes stale Mongo status', async () => {
      const client = mockClient();
      client.data.user = 'u1';
      const friend = {
        id: 'u2',
        live_status: UserLiveStatus.OFFLINE,
      };
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2', 'u3']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockFriendReqService.getFriendPresenceProfiles.mockResolvedValue([
        friend,
      ]);
      mockRedisService.incr.mockResolvedValue(4);

      await service.emitOnlineFriendSnapshot(client);

      expect(
        mockFriendReqService.getFriendPresenceProfiles,
      ).toHaveBeenCalledWith('u1', ['u2']);
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u1',
      );
      expect(client.emit).toHaveBeenCalledWith('friend:online:snapshot', {
        version: 4,
        onlineCount: 1,
        totalFriends: 2,
        friends: [
          {
            id: 'u2',
            live_status: UserLiveStatus.ONLINE,
          },
        ],
      });
    });
  });

  describe('emitFriendshipAccepted', () => {
    it('sends an online delta to both players when both are connected', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1', 'u2']);
      mockFriendReqService.getFriendPresenceProfiles.mockImplementation(
        (_recipientId: string, [friendId]: string[]) =>
          Promise.resolve([
            { id: friendId, live_status: UserLiveStatus.OFFLINE },
          ]),
      );
      mockRedisService.incr.mockResolvedValue(9);

      await service.emitFriendshipAccepted('u1', 'u2');

      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u1',
      );
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u2',
      );
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 9,
          online: true,
          friend: { id: 'u2', live_status: UserLiveStatus.ONLINE },
        },
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 9,
          online: true,
          friend: { id: 'u1', live_status: UserLiveStatus.ONLINE },
        },
      );
    });

    it('emits nothing when the accepting player is the only one connected', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1']);

      await service.emitFriendshipAccepted('u1', 'u2');

      expect(mockGateway.server.emit).not.toHaveBeenCalled();
    });
  });

  describe('emitFriendshipRemoved', () => {
    it('sends an offline delta to both players so each drops the other', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1', 'u2']);
      mockRedisService.incr.mockResolvedValue(11);

      await service.emitFriendshipRemoved('u1', 'u2');

      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u1',
      );
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u2',
      );
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 11,
          online: false,
          friend: { id: 'u2' },
        },
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 11,
          online: false,
          friend: { id: 'u1' },
        },
      );
    });

    it('still drops a connected player whose removed friend is offline', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1']);
      mockRedisService.incr.mockResolvedValue(12);

      await service.emitFriendshipRemoved('u1', 'u2');

      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.to).not.toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledTimes(1);
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 12,
          online: false,
          friend: { id: 'u2' },
        },
      );
    });
  });

  describe('emitUnfriend', () => {
    it('keeps the existing friend list update contract', async () => {
      await service.emitUnfriend('u2');

      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:list:update',
        { friendListUpdated: true },
      );
    });
  });

  describe('disconnectByUserId', () => {
    it('disconnects every socket in the cross-instance user room', async () => {
      await service.disconnectByUserId('u1');

      expect(mockGateway.server.in).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.disconnectSockets).toHaveBeenCalledWith(true);
    });
  });

  describe('broadcast', () => {
    it('emits on socket server', () => {
      service.broadcast('undermaintainance:status', { ok: true });

      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'undermaintainance:status',
        { ok: true },
      );
    });

    it('throws when server is missing', () => {
      const original = mockGateway.server;
      mockGateway.server = null as any;

      expect(() => service.broadcast('x', {})).toThrow(
        InternalServerErrorException,
      );

      mockGateway.server = original;
    });
  });
});
