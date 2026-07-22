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
import { SocketStatus } from './enums/socket.enum';
import { Socket } from 'socket.io';

describe('SocketService', () => {
  let service: SocketService;

  const connectedSockets = new Map<string, Socket>();
  const socketToUser = new Map<string, string>();

  const mockClient = () =>
    ({
      id: 'socket-1',
      data: {} as Record<string, unknown>,
      handshake: { auth: {}, headers: {} },
      emit: jest.fn(),
      disconnect: jest.fn(),
    }) as unknown as Socket;

  const mockGateway = {
    server: { emit: jest.fn(), to: jest.fn().mockReturnThis() },
    connectedSockets,
    socketToUser,
  };

  const mockTokenService = {
    verifyAccessToken: jest.fn(),
  };

  const mockAuthService = {
    verifySession: jest.fn(),
  };

  const mockRedisService = {
    hget: jest.fn(),
    hset: jest.fn(),
    hdel: jest.fn(),
  };

  const mockUserService = {
    updateById: jest.fn(),
    broadcastUserStatus: jest.fn(),
  };

  const mockClientConfigService = {
    findByVersion: jest.fn(),
  };

  beforeEach(async () => {
    connectedSockets.clear();
    socketToUser.clear();
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SocketService,
        { provide: SocketGateway, useValue: mockGateway },
        { provide: ClientConfigService, useValue: mockClientConfigService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: TokenService, useValue: mockTokenService },
        { provide: AuthService, useValue: mockAuthService },
        { provide: UserService, useValue: mockUserService },
      ],
    }).compile();

    service = module.get<SocketService>(SocketService);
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
    it('stores session, marks online, tracks socket, and emits 202', async () => {
      const client = mockClient();
      mockRedisService.hget.mockResolvedValue(null);

      await service.registerConnection(client, 'u1');

      expect(client.data.user).toBe('u1');
      expect(mockRedisService.hset).toHaveBeenCalledWith('sessions:u1', {
        socket_id: 'socket-1',
        socketStatus: SocketStatus.CONNECTED,
        lastSeen: expect.any(Date),
      });
      expect(mockUserService.updateById).toHaveBeenCalledWith('u1', {
        liveStatus: UserLiveStatus.ONLINE,
      });
      expect(connectedSockets.get('socket-1')).toBe(client);
      expect(socketToUser.get('socket-1')).toBe('u1');
      expect(mockUserService.broadcastUserStatus).toHaveBeenCalled();
      expect(client.emit).toHaveBeenCalledWith('message', { status: 202 });
    });

    it('disconnects previous socket for the same user', async () => {
      const client = mockClient();
      const oldSocket = {
        id: 'old-socket',
        disconnect: jest.fn(),
      } as unknown as Socket;
      connectedSockets.set('old-socket', oldSocket);
      mockRedisService.hget.mockResolvedValue('old-socket');

      await service.registerConnection(client, 'u1');

      expect(oldSocket.disconnect).toHaveBeenCalledWith(true);
    });
  });

  describe('unregisterConnection', () => {
    it('marks offline, clears redis fields, and untracks socket', async () => {
      const client = mockClient();
      client.data.user = 'u1';
      connectedSockets.set('socket-1', client);
      socketToUser.set('socket-1', 'u1');

      await service.unregisterConnection(client);

      expect(mockUserService.updateById).toHaveBeenCalledWith('u1', {
        liveStatus: UserLiveStatus.OFFLINE,
      });
      expect(mockRedisService.hdel).toHaveBeenCalledWith(
        'sessions:u1',
        'socket_id',
        'socketStatus',
        'lastSeen',
      );
      expect(connectedSockets.has('socket-1')).toBe(false);
      expect(socketToUser.has('socket-1')).toBe(false);
      expect(client.data.user).toBeUndefined();
    });
  });

  describe('disconnectByUserId', () => {
    it('disconnects tracked socket when session has socket_id', async () => {
      const tracked = { disconnect: jest.fn() } as unknown as Socket;
      connectedSockets.set('socket-1', tracked);
      mockRedisService.hget.mockResolvedValue('socket-1');

      await service.disconnectByUserId('u1');

      expect(tracked.disconnect).toHaveBeenCalledWith(true);
    });

    it('no-ops when user has no socket_id', async () => {
      mockRedisService.hget.mockResolvedValue(null);

      await service.disconnectByUserId('u1');

      expect(connectedSockets.size).toBe(0);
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
