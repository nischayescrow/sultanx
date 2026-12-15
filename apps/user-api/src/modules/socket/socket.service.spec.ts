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
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { CrewMemberService } from '../crew-member/crew-member.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { PresenceState } from '../redis/presence.constants';
import { APP_STATUS } from '../config/app-status.token';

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
      fetchSockets: jest.fn().mockResolvedValue([{ id: 'socket-1', emit: jest.fn() }]),
      socketsJoin: jest.fn(),
      socketsLeave: jest.fn(),
    },
  };

  const mockTokenService = {
    verifyAccessToken: jest.fn(),
  };

  const mockAuthService = {
    verifySession: jest.fn(),
    isSessionReplaced: jest.fn().mockResolvedValue(false),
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
    findByIdFullDoc: jest.fn(),
    getPlayerIdByUserId: jest.fn(),
    setLiveStatus: jest.fn(),
    markOnlineIfOffline: jest.fn(),
  };

  const mockFriendReqService = {
    getAllFriendIds: jest.fn(),
    getFriendPresenceProfiles: jest.fn(),
    groupUserIdsByLanguage: jest.fn(),
    getPresenceProfile: jest.fn(),
    emitPendingReceivedRequests: jest.fn().mockResolvedValue(undefined),
  };

  const mockAppStatus = {
    legacySocketStatus: jest.fn(),
  };

  const mockClientConfigService = {
    findByVersion: jest.fn(),
  };

  const mockLocalService = {
    translateByI18: jest.fn((key: string) => {
      if (key === 'common.Unauthorized') return 'Unauthorized request!';
      if (key === 'common.NoActiveSession')
        return 'No active session, please login again!';
      if (key === 'common.APlayer') return 'A player';
      if (key === 'common.FriendIsOnline') return 'is online';
      if (key === 'common.SomethingWentWrong') return 'Something went wrong!';
      if (key === 'common.VersionMustBeNumeric')
        return 'version must be a numeric string';
      if (key === 'common.ClientConfigNotFound')
        return 'Client config not found for this build version.';
      return key;
    }),
  };

  const mockGameSetting = {
    getUserLang: jest.fn().mockResolvedValue(Language.ENGLISH),
    getUsersLang: jest.fn().mockResolvedValue(new Map()),
  };

  const mockCrewMemberService = {
    findCrewIdByUserId: jest.fn().mockResolvedValue(null),
    getRoster: jest.fn().mockResolvedValue(null),
    buildBoardCard: jest.fn().mockResolvedValue(null),
    listMemberUserIds: jest.fn().mockResolvedValue([]),
    buildSnapshot: jest.fn().mockResolvedValue(null),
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
    mockUserService.setLiveStatus.mockResolvedValue(undefined);
    mockUserService.markOnlineIfOffline.mockResolvedValue(true);
    mockUserService.findByIdFullDoc.mockResolvedValue({ playerId: '1000000001' });
    mockUserService.getPlayerIdByUserId.mockImplementation((userId: string) =>
      Promise.resolve(userId === 'u1' ? '1000000001' : '1000000002'),
    );
    mockFriendReqService.getAllFriendIds.mockResolvedValue([]);
    mockFriendReqService.getFriendPresenceProfiles.mockResolvedValue([]);
    mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(new Map());
    mockGameSetting.getUserLang.mockResolvedValue(Language.ENGLISH);
    mockGameSetting.getUsersLang.mockResolvedValue(new Map());
    mockCrewMemberService.getRoster.mockResolvedValue(null);
    mockCrewMemberService.buildSnapshot.mockResolvedValue(null);
    mockCrewMemberService.buildBoardCard.mockResolvedValue(null);
    mockCrewMemberService.listMemberUserIds.mockResolvedValue([]);
    mockLocalService.translateByI18.mockImplementation((key: string) => {
      if (key === 'common.Unauthorized') return 'Unauthorized request!';
      if (key === 'common.NoActiveSession')
        return 'No active session, please login again!';
      if (key === 'common.APlayer') return 'A player';
      if (key === 'common.FriendIsOnline') return 'is online';
      if (key === 'common.SomethingWentWrong') return 'Something went wrong!';
      if (key === 'common.VersionMustBeNumeric')
        return 'version must be a numeric string';
      if (key === 'common.ClientConfigNotFound')
        return 'Client config not found for this build version.';
      return key;
    });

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
        { provide: LocalizationService, useValue: mockLocalService },
        { provide: GameSettingService, useValue: mockGameSetting },
        { provide: CrewMemberService, useValue: mockCrewMemberService },
        { provide: APP_STATUS, useValue: mockAppStatus },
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

  describe('verifyClientAuth', () => {
    it('rejects when token is missing', async () => {
      const client = mockClient();

      const result = await service.verifyClientAuth(client);

      expect(result).toEqual({ errorMessage: 'Unauthorized request!' });
      expect(client.disconnect).not.toHaveBeenCalled();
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

      const result = await service.verifyClientAuth(client);

      expect(result).toEqual({ userId: 'u1', sessionId: 's1' });
    });

    it('a session replaced on another device carries the code; any other dead session does not', async () => {
      const client = mockClient();
      (client.handshake as any).auth = { token: 'token' };
      mockTokenService.verifyAccessToken.mockResolvedValue({
        session_id: 's1',
        user_id: 'u1',
      });
      mockAuthService.verifySession.mockResolvedValue(null);
      const errorMessage = 'No active session, please login again!';

      mockAuthService.isSessionReplaced.mockResolvedValueOnce(true);
      await expect(service.verifyClientAuth(client)).resolves.toEqual({
        errorMessage,
        code: 'SESSION_REPLACED',
      });
      expect(mockAuthService.isSessionReplaced).toHaveBeenCalledWith(
        's1',
        'u1',
      );

      await expect(service.verifyClientAuth(client)).resolves.toEqual({
        errorMessage,
      });
    });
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

    it('can skip emit/disconnect for middleware use', async () => {
      const client = mockClient();

      const result = await service.authenticateClient(client, {
        notifyAndDisconnect: false,
      });

      expect(result).toBeNull();
      expect(client.emit).not.toHaveBeenCalled();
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
      expect(mockUserService.markOnlineIfOffline).toHaveBeenCalledWith('u1');
      expect(mockUserService.updateById).not.toHaveBeenCalled();
      expect(client.emit).toHaveBeenCalledWith('message', { status: 202 });
      expect(client.emit).toHaveBeenCalledWith('friend:online:snapshot', {
        version: 1,
        onlineCount: 0,
        totalFriends: 0,
        friends: [],
      });
      expect(
        mockFriendReqService.emitPendingReceivedRequests,
      ).toHaveBeenCalledWith(client);
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'friendPresence:version:u1',
      );
    });

    it('keeps in-room status when connect races a status write', async () => {
      let status: UserLiveStatus = UserLiveStatus.OFFLINE;
      let releaseConnectWrite: () => void = () => undefined;
      const connectWriteStarted = new Promise<void>((resolve) => {
        mockUserService.markOnlineIfOffline.mockImplementation(async () => {
          resolve();
          await new Promise<void>((release) => {
            releaseConnectWrite = release;
          });
          if (status !== UserLiveStatus.OFFLINE) return false;
          status = UserLiveStatus.ONLINE;
          return true;
        });
      });
      mockUserService.setLiveStatus.mockImplementation(async (_id, next) => {
        status = next;
      });

      const client = mockClient();
      const connect = service.registerConnection(client, 'u1');
      await connectWriteStarted;
      await service.setPlayerLiveStatus(client, UserLiveStatus.IN_ROOM);
      releaseConnectWrite();
      await connect;

      expect(status).toBe(UserLiveStatus.IN_ROOM);
    });

    it('does not clear in-game status on reconnect', async () => {
      const client = mockClient();
      let status: UserLiveStatus = UserLiveStatus.IN_GAME;
      mockUserService.markOnlineIfOffline.mockImplementation(async () => {
        if (status !== UserLiveStatus.OFFLINE) return false;
        status = UserLiveStatus.ONLINE;
        return true;
      });

      await service.registerConnection(client, 'u1');

      expect(status).toBe(UserLiveStatus.IN_GAME);
      expect(mockUserService.updateById).not.toHaveBeenCalled();
    });

    it('joins its session room, so a sign-in elsewhere can reach exactly this device', async () => {
      const client = mockClient();
      client.data.session = 's1';

      await service.registerConnection(client, 'u1');

      expect(client.join).toHaveBeenCalledWith('session:s1');
      expect(client.join).toHaveBeenCalledWith('user:u1');
      expect(mockRedisService.registerPresence).toHaveBeenCalled();
    });

    it('a session replaced during the handshake is told and never claims presence from the new device', async () => {
      const client = mockClient();
      client.data.session = 's1';
      mockAuthService.isSessionReplaced.mockResolvedValueOnce(true);

      await service.registerConnection(client, 'u1');

      expect(mockGateway.server.to).toHaveBeenCalledWith('session:s1');
      expect(mockGateway.server.emit).toHaveBeenCalledWith('session:replaced', {
        status: 401,
        code: 'SESSION_REPLACED',
        session_id: 's1',
      });
      expect(mockGateway.server.disconnectSockets).toHaveBeenCalledWith(true);
      expect(client.join).not.toHaveBeenCalledWith('user:u1');
      expect(mockRedisService.registerPresence).not.toHaveBeenCalled();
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

    it('broadcasts message event to online friends when announcing online', async () => {
      const client = mockClient();
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(
        new Map([[Language.ENGLISH, ['u2']]]),
      );
      mockFriendReqService.getPresenceProfile.mockResolvedValue({
        id: '1000000001',
        first_name: 'Nova',
        last_name: 'Drift',
        equipped_avatarFrame: 0,
        equipped_nameFrame: 0,
        equipped_title: {},
        rank_text: 'Salik',
        rank_id: 1,
        level: 5,
        picture: null,
        avatar_id: 1,
        live_status: UserLiveStatus.OFFLINE,
      });
      mockRedisService.incr.mockResolvedValue(3);

      await service.registerConnection(client, 'u1');

      expect(mockLocalService.translateByI18).toHaveBeenCalledWith(
        'common.FriendIsOnline',
        Language.ENGLISH,
      );
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        expect.objectContaining({
          version: 3,
          online: true,
          friend: expect.objectContaining({
            id: '1000000001',
            live_status: UserLiveStatus.ONLINE,
          }),
        }),
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith('message', {
        status: 200,
        message: 'Nova Drift is online',
      });
    });
  });

  describe('endReplacedSession (Authentication #26)', () => {
    it('tells only the old session, then disconnects it; the user room is not addressed', () => {
      const calls: string[] = [];
      mockGateway.server.emit.mockImplementationOnce((event: string) => {
        calls.push(`emit ${event}`);
      });
      mockGateway.server.disconnectSockets.mockImplementationOnce(() => {
        calls.push('disconnect');
      });

      service.endReplacedSession('s1');

      expect(calls).toEqual(['emit session:replaced', 'disconnect']);
      expect(mockGateway.server.to.mock.calls).toEqual([['session:s1']]);
      expect(mockGateway.server.in.mock.calls).toEqual([['session:s1']]);
    });

    it('a socket failure never reaches the sign-in', () => {
      mockGateway.server.emit.mockImplementationOnce(() => {
        throw new Error('adapter down');
      });
      expect(() => service.endReplacedSession('s1')).not.toThrow();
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
          friend: { id: '1000000001' },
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
          friend: { id: '1000000001' },
        },
      );
    });
  });

  describe('presence lease refresh self-heal (live-socket + stale Redis)', () => {
    const refreshMs = Number(process.env.PRESENCE_REFRESH_MS ?? 20_000);

    it('re-registers presence when refresh fails but the socket is still connected', async () => {
      const client = mockClient();
      mockRedisService.refreshPresenceLease.mockResolvedValue(false);
      mockGateway.server.fetchSockets.mockResolvedValue([{ id: 'socket-1' }]);

      await service.registerConnection(client, 'u1');
      mockRedisService.registerPresence.mockClear();

      await jest.advanceTimersByTimeAsync(refreshMs);

      expect(mockGateway.server.in).toHaveBeenCalledWith('socket-1');
      expect(mockRedisService.registerPresence).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );
    });

    it('stops the refresh timer when the socket is gone', async () => {
      const client = mockClient();
      mockRedisService.refreshPresenceLease.mockResolvedValue(false);
      mockGateway.server.fetchSockets.mockResolvedValue([]);

      await service.registerConnection(client, 'u1');
      mockRedisService.registerPresence.mockClear();

      await jest.advanceTimersByTimeAsync(refreshMs);
      expect(mockRedisService.registerPresence).not.toHaveBeenCalled();

      mockRedisService.refreshPresenceLease.mockClear();
      await jest.advanceTimersByTimeAsync(refreshMs);
      expect(mockRedisService.refreshPresenceLease).not.toHaveBeenCalled();
    });

    it('reproduces the old death spiral: lease→grace→offline while socket stays up, then self-heals', async () => {
      const client = mockClient();
      await service.registerConnection(client, 'u1');

      // Reaper: lease expired while TCP socket still connected.
      mockRedisService.listDuePresenceDeadlines.mockResolvedValue([
        { userId: 'u1', socketId: 'socket-1', kind: 'lease' },
      ]);
      mockRedisService.exists.mockResolvedValue(0);
      mockRedisService.beginPresenceGrace.mockResolvedValue(true);
      await service.processExpiredPresenceDeadlines();
      expect(mockRedisService.beginPresenceGrace).toHaveBeenCalledWith(
        'u1',
        'socket-1',
      );

      // Grace finished → Redis offline, socket still in user room.
      mockRedisService.listDuePresenceDeadlines.mockResolvedValue([
        { userId: 'u1', socketId: 'socket-1', kind: 'grace' },
      ]);
      mockRedisService.finalizePresenceOffline.mockResolvedValue(true);
      mockFriendReqService.getAllFriendIds.mockResolvedValue([]);
      await service.processExpiredPresenceDeadlines();
      expect(mockRedisService.getConnectedUserIds).not.toHaveBeenCalledWith([
        'u1',
      ]);

      // Next refresh fails (owner gone) but socket is alive → heal.
      mockRedisService.refreshPresenceLease.mockResolvedValue(false);
      mockGateway.server.fetchSockets.mockResolvedValue([{ id: 'socket-1' }]);
      mockRedisService.registerPresence.mockClear();

      await jest.advanceTimersByTimeAsync(refreshMs);

      expect(mockRedisService.registerPresence).toHaveBeenCalledWith(
        'u1',
        'socket-1',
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
      mockFriendReqService.getAllFriendIds.mockImplementation((userId: string) =>
        Promise.resolve(userId === 'u1' ? ['u2', 'u3'] : ['u1']),
      );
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
          totalFriends: 2,
        },
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 9,
          online: true,
          friend: { id: 'u1', live_status: UserLiveStatus.ONLINE },
          totalFriends: 1,
        },
      );
    });

    it('still sends totalFriends when the new friend is offline', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1']);
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u2', 'u3']);
      mockRedisService.incr.mockResolvedValue(10);

      await service.emitFriendshipAccepted('u1', 'u2');

      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.to).not.toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledTimes(1);
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 10,
          totalFriends: 2,
        },
      );
      expect(mockFriendReqService.getFriendPresenceProfiles).not.toHaveBeenCalled();
    });

    it('emits nothing when neither player is connected', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue([]);

      await service.emitFriendshipAccepted('u1', 'u2');

      expect(mockGateway.server.emit).not.toHaveBeenCalled();
    });
  });

  describe('emitFriendshipRemoved', () => {
    it('sends an offline delta to both players so each drops the other', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1', 'u2']);
      mockFriendReqService.getAllFriendIds.mockImplementation((userId: string) =>
        Promise.resolve(userId === 'u1' ? ['u3'] : []),
      );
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
          friend: { id: '1000000002' },
          totalFriends: 1,
        },
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 11,
          online: false,
          friend: { id: '1000000001' },
          totalFriends: 0,
        },
      );
    });

    it('still drops a connected player whose removed friend is offline', async () => {
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1']);
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['u3']);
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
          friend: { id: '1000000002' },
          totalFriends: 1,
        },
      );
    });
  });

  describe('emitFriendProfileChanged', () => {
    it('sends only id + changed non-localized fields to connected friends', async () => {
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['f1', 'f2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['f1', 'f2']);
      mockFriendReqService.getPresenceProfile.mockResolvedValue({
        id: 'u1',
        first_name: 'Nova',
        last_name: 'Drift',
        equipped_avatarFrame: 3,
        equipped_nameFrame: 1,
        equipped_title: { 1: 'Ace' },
        rank_text: 'Salik',
        rank_id: 1,
        level: 12,
        picture: null,
        avatar_id: 7,
        live_status: UserLiveStatus.ONLINE,
      });
      mockRedisService.incr.mockResolvedValue(21);

      await service.emitFriendProfileChanged('u1', [
        'first_name',
        'avatar_id',
        'level',
      ]);

      expect(mockFriendReqService.getPresenceProfile).toHaveBeenCalledWith(
        'u1',
        Language.ENGLISH,
      );
      expect(mockFriendReqService.groupUserIdsByLanguage).not.toHaveBeenCalled();
      expect(mockGateway.server.emit).toHaveBeenCalledTimes(2);
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 21,
          friend: {
            id: 'u1',
            first_name: 'Nova',
            avatar_id: 7,
            level: 12,
          },
        },
      );
    });

    it('localizes title/rank patches per friend language', async () => {
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['f1', 'f2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['f1', 'f2']);
      mockFriendReqService.groupUserIdsByLanguage.mockResolvedValue(
        new Map([
          [Language.ENGLISH, ['f1']],
          [Language.ARABIC, ['f2']],
        ]),
      );
      mockFriendReqService.getPresenceProfile.mockImplementation(
        (_userId: string, language: Language) =>
          Promise.resolve({
            id: 'u1',
            first_name: 'Nova',
            last_name: '',
            equipped_avatarFrame: 0,
            equipped_nameFrame: 0,
            equipped_title: {
              2: language === Language.ARABIC ? 'بطل' : 'Champion',
            },
            rank_text: language === Language.ARABIC ? 'سالك' : 'Salik',
            rank_id: 1,
            level: 5,
            picture: null,
            avatar_id: 1,
            live_status: UserLiveStatus.ONLINE,
          }),
      );
      mockRedisService.incr.mockResolvedValue(22);

      await service.emitFriendProfileChanged('u1', [
        'equipped_title',
        'rank_text',
      ]);

      expect(mockGateway.server.to).toHaveBeenCalledWith('user:f1');
      expect(mockGateway.server.to).toHaveBeenCalledWith('user:f2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 22,
          friend: {
            id: 'u1',
            equipped_title: { 2: 'Champion' },
            rank_text: 'Salik',
          },
        },
      );
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'friend:presence:changed',
        {
          version: 22,
          friend: {
            id: 'u1',
            equipped_title: { 2: 'بطل' },
            rank_text: 'سالك',
          },
        },
      );
    });

    it('emits nothing when the user has no connected friends', async () => {
      mockFriendReqService.getAllFriendIds.mockResolvedValue(['f1']);
      mockRedisService.getConnectedUserIds.mockResolvedValue([]);

      await service.emitFriendProfileChanged('u1', ['first_name']);

      expect(mockFriendReqService.getPresenceProfile).not.toHaveBeenCalled();
      expect(mockGateway.server.emit).not.toHaveBeenCalled();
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

  describe('setPlayerLiveStatus', () => {
    it('persists liveStatus via UserService for authenticated clients', async () => {
      const client = mockClient();
      client.data.user = 'u1';

      const ok = await service.setPlayerLiveStatus(
        client,
        UserLiveStatus.IN_PRIVATE_ROOM,
      );

      expect(ok).toBe(true);
      expect(mockUserService.setLiveStatus).toHaveBeenCalledWith(
        'u1',
        UserLiveStatus.IN_PRIVATE_ROOM,
      );
    });

    it('rejects unauthenticated clients', async () => {
      const client = mockClient();

      const ok = await service.setPlayerLiveStatus(
        client,
        UserLiveStatus.IN_GAME,
      );

      expect(ok).toBe(false);
      expect(mockUserService.setLiveStatus).not.toHaveBeenCalled();
      expect(client.emit).toHaveBeenCalledWith('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
    });
  });

  describe('crew online board', () => {
    const card = {
      id: '1000000001',
      first_name: 'Aisha',
      last_name: '',
      equipped_avatarFrame: 1,
      equipped_nameFrame: 1,
      equipped_title: { 12: 'Al-Amir' },
      rank_text: 'SALIK',
      rank_id: 6,
      level: 18,
      picture: null,
      avatar_id: 4,
      live_status: UserLiveStatus.ONLINE,
      userId: 'u1',
      role: 0,
      online: true,
    };

    it('emits an online-only snapshot with version to the caller', async () => {
      const client = mockClient();
      client.data.user = 'u1';
      mockCrewMemberService.buildSnapshot.mockResolvedValue({
        crewId: 'crew-1',
        onlineCount: 1,
        memberCount: 4,
        members: [card],
      });
      mockRedisService.incr.mockResolvedValue(2);

      const sent = await service.emitCrewMembersSnapshot(client);

      expect(sent).toBe(true);
      expect(client.join).toHaveBeenCalledWith('crew:crew-1');
      expect(client.emit).toHaveBeenCalledWith('crew:members:snapshot', {
        version: 2,
        crewId: 'crew-1',
        onlineCount: 1,
        memberCount: 4,
        members: [card],
      });
      expect(mockRedisService.incr).toHaveBeenCalledWith(
        'crewPresence:version:u1',
      );
    });

    it('adds a connected member to each other online crewmate', async () => {
      mockCrewMemberService.getRoster.mockResolvedValue({
        crewId: 'crew-1',
        role: 0,
        memberUserIds: ['u1', 'u2'],
      });
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1', 'u2']);
      mockGameSetting.getUsersLang.mockResolvedValue(
        new Map([['u2', Language.ENGLISH]]),
      );
      mockCrewMemberService.buildBoardCard.mockResolvedValue(card);
      mockRedisService.incr.mockResolvedValue(5);

      await service.emitCrewMemberOnline('u1');

      expect(mockGateway.server.to).toHaveBeenCalledWith('user:u2');
      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'crew:member:presence',
        expect.objectContaining({
          version: 5,
          crewId: 'crew-1',
          online: true,
          onlineCount: 2,
          memberCount: 2,
          member: card,
        }),
      );
      expect(mockGateway.server.emit).not.toHaveBeenCalledWith(
        'crew:member:presence',
        expect.objectContaining({
          member: expect.objectContaining({ userId: 'u2' }),
        }),
      );
    });

    it('sends a remove delta when a member goes offline', async () => {
      mockCrewMemberService.getRoster.mockResolvedValue({
        crewId: 'crew-1',
        role: 2,
        memberUserIds: ['u1', 'u2'],
      });
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockRedisService.incr.mockResolvedValue(6);

      await service.emitCrewMemberOffline('u1');

      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'crew:member:presence',
        {
          version: 6,
          crewId: 'crew-1',
          online: false,
          onlineCount: 1,
          memberCount: 2,
          member: { id: '1000000001' },
        },
      );
    });

    it('patches live status without removing the row', async () => {
      mockCrewMemberService.getRoster.mockResolvedValue({
        crewId: 'crew-1',
        role: 2,
        memberUserIds: ['u1', 'u2'],
      });
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u1', 'u2']);
      mockRedisService.incr.mockResolvedValue(7);

      await service.emitCrewMemberStatus('u1', UserLiveStatus.IN_GAME);

      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'crew:member:presence',
        {
          version: 7,
          crewId: 'crew-1',
          onlineCount: 2,
          memberCount: 2,
          member: { id: '1000000001', live_status: UserLiveStatus.IN_GAME },
        },
      );
    });

    it('drops a removed member from online crewmates and leaves the crew room', async () => {
      mockCrewMemberService.listMemberUserIds.mockResolvedValue(['u2']);
      mockRedisService.getConnectedUserIds.mockResolvedValue(['u2']);
      mockRedisService.incr.mockResolvedValue(8);

      await service.emitCrewMemberRemoved('crew-1', 'u1');

      expect(mockGateway.server.emit).toHaveBeenCalledWith(
        'crew:member:presence',
        {
          version: 8,
          crewId: 'crew-1',
          online: false,
          onlineCount: 1,
          memberCount: 1,
          member: { id: '1000000001' },
        },
      );
      expect(mockGateway.server.in).toHaveBeenCalledWith('user:u1');
      expect(mockGateway.server.socketsLeave).toHaveBeenCalledWith(
        'crew:crew-1',
      );
    });
  });

  describe('plate auction events', () => {
    it('emits once to the auction and live rooms together (no duplicate delivery)', () => {
      service.emitPlateAuctionBidUpdated({ auctionId: 'a1' } as never);

      expect(mockGateway.server.to).toHaveBeenCalledTimes(1);
      expect(mockGateway.server.to).toHaveBeenCalledWith([
        'plate-auction:a1',
        'plate-auction:live',
      ]);
      expect(mockGateway.server.emit).toHaveBeenCalledTimes(1);
    });
  });

  describe('undermaintainance:get-status (legacy handshake, P8.2)', () => {
    it('replies with the policy/maintenance merge for the build', async () => {
      const client = mockClient();
      client.data = { user: 'u1' };
      mockAppStatus.legacySocketStatus.mockResolvedValueOnce({
        updateRequired: true,
        underMaintenance: false,
        message: '',
      });

      await service.checkUnderMaintainanceStatus(client, { version: '7' });

      expect(mockAppStatus.legacySocketStatus).toHaveBeenCalledWith(
        7,
        Language.ENGLISH,
      );
      expect(client.emit).toHaveBeenCalledWith('undermaintainance:status', {
        updateRequired: true,
        underMaintenance: false,
        message: '',
      });
    });

    it('keeps the 404 when no row exists and nothing applies', async () => {
      const client = mockClient();
      client.data = { user: 'u1' };
      mockAppStatus.legacySocketStatus.mockResolvedValueOnce(null);

      await service.checkUnderMaintainanceStatus(client, { version: '7' });

      expect(client.emit).toHaveBeenCalledWith(
        'message',
        expect.objectContaining({
          status: 404,
          code: 'CLIENT_CONFIG_NOT_FOUND',
        }),
      );
    });
  });
});
