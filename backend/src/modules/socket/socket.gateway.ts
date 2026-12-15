import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  forwardRef,
  Inject,
  InternalServerErrorException,
  Logger,
} from '@nestjs/common';
import { SocketService } from './socket.service';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { RoomInviteService } from '@/modules/room-invite/room-invite.service';
import { CrewJoinRequestService } from '@/modules/crew-join-request/crew-join-request.service';
import { RedisService } from '../redis/redis.service';
import { isAllowedCorsOrigin } from '../redis/presence.constants';
import { validateSocketPayload } from './socket-payload.util';
import {
  CrewInviteRespondDto,
  CrewInviteSendDto,
  CrewJoinRequestDto,
  CrewJoinRespondDto,
  FriendRequestRespondDto,
  FriendRequestSendDto,
  PlateAuctionSubscribeDto,
  PlayerStatusSetDto,
  RoomInviteRespondDto,
  RoomInviteSendDto,
  UnderMaintenanceStatusDto,
} from './dto/socket-events.dto';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

const SOCKET_RATE_LIMITS = {
  friendRequest: { limit: 20, windowSeconds: 60 },
  roomInvite: { limit: 20, windowSeconds: 60 },
  friendOnlineGet: { limit: 30, windowSeconds: 60 },
  plateAuctionSubscribe: { limit: 60, windowSeconds: 60 },
  playerStatusSet: { limit: 60, windowSeconds: 60 },
  crewMembersGet: { limit: 30, windowSeconds: 60 },
  crewJoin: { limit: 20, windowSeconds: 60 },
} as const;

/**
 * Socket.IO CORS for Unity-first clients (same policy as HTTP).
 * Missing Origin → allow; browser Origin → SOCKET_ALLOWED_ORIGINS only.
 */
function buildSocketCors() {
  return {
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      if (isAllowedCorsOrigin(origin)) {
        callback(null, true);
        return;
      }
      callback(new Error('Origin not allowed'), false);
    },
  };
}

@WebSocketGateway({
  // Unity mobile clients often stall briefly in background / poor networks.
  // 5s pingTimeout was disconnecting live sockets and causing empty-room
  // friend:request:received misses while the sender still got HTTP-style 200.
  pingInterval: 10000,
  pingTimeout: 20000,
  cors: buildSocketCors(),
  namespace: '/socket',
})
export class SocketGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(SocketGateway.name);

  constructor(
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendService: FriendReqService,
    @Inject(forwardRef(() => RoomInviteService))
    private readonly roomInviteService: RoomInviteService,
    @Inject(forwardRef(() => CrewJoinRequestService))
    private readonly crewJoinRequestService: CrewJoinRequestService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
  ) {}

  @WebSocketServer()
  public server: Server | null = null;

  /** Localized socket toast for the acting user (English fallback). */
  private async emitLocalizedMessage(
    client: Socket,
    status: number,
    key: string,
    extra?: Record<string, unknown>,
  ): Promise<void> {
    const userId = client.data?.user as string | undefined;
    const lang = userId
      ? await this.gameSettingService.getUserLang(userId)
      : Language.ENGLISH;
    client.emit('message', {
      status,
      message: this.localService.translateByI18(key, lang),
      ...extra,
    });
  }

  /**
   * Auth runs in Socket.IO middleware before the connection is accepted, so
   * `client.data.user` is set before any `@SubscribeMessage` handler can run.
   */
  afterInit(server: Server) {
    server.use(async (socket, next) => {
      try {
        const result = await this.socketService.verifyClientAuth(socket);
        if ('errorMessage' in result) {
          const code = result.code ? { code: result.code } : {};
          socket.emit('message', {
            status: 401,
            message: result.errorMessage,
            ...code,
          });
          // `data` reaches the client with its connect error (Authentication #26: SESSION_REPLACED)
          next(
            Object.assign(new Error('Unauthorized'), {
              data: { status: 401, ...code },
            }),
          );
          return;
        }

        socket.data.user = result.userId;
        (socket.data as { session?: string }).session = result.sessionId;
        next();
      } catch (error) {
        this.logger.warn(`Socket auth middleware failed: ${error}`);
        next(new Error('Unauthorized'));
      }
    });
  }

  /**
   * Register Redis presence and friend snapshot after middleware auth.
   * Never rejects: Nest does not await this hook, so a thrown error would be an
   * unhandled rejection that stops the process for every connected player.
   * On failure the client is told and disconnected; it can reconnect.
   */
  async handleConnection(client: Socket) {
    try {
      const userId = client.data.user as string | undefined;
      if (!userId) {
        await this.emitLocalizedMessage(client, 401, 'common.Unauthorized');
        client.disconnect();
        return;
      }

      await this.socketService.registerConnection(client, userId);
    } catch (error) {
      this.logger.error(`handleConnection failed: ${error}`);
      try {
        await this.emitLocalizedMessage(
          client,
          500,
          'common.SomethingWentWrong',
        );
      } catch {
        // Redis may be the failure; the disconnect below is what matters.
      }
      client.disconnect();
    }
  }

  /** Start disconnect grace so brief reconnects do not flip friends offline. */
  async handleDisconnect(client: Socket) {
    try {
      await this.socketService.unregisterConnection(client);
    } catch (error) {
      this.logger.warn(`handleDisconnect failed: ${error}`);
      client?.disconnect();
    }
  }

  /** Fail closed: every event requires middleware-authenticated `client.data.user`. */
  private async requireSocketUser(client: Socket): Promise<string | null> {
    const userId = client.data.user as string | undefined;
    if (!userId) {
      await this.emitLocalizedMessage(client, 401, 'common.Unauthorized');
      return null;
    }
    return userId;
  }

  /** Per-user Redis token bucket for noisy socket actions. */
  private async enforceRateLimit(
    client: Socket,
    action: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean> {
    const userId = client.data.user;
    if (!userId) {
      await this.emitLocalizedMessage(client, 401, 'common.Unauthorized');
      return false;
    }

    const allowed = await this.redisService.checkRateLimit(
      `socket:rate:${action}:${userId}`,
      limit,
      windowSeconds,
    );

    if (!allowed) {
      await this.emitLocalizedMessage(client, 429, 'common.RateLimited', {
        code: 'RATE_LIMITED',
      });
    }

    return allowed;
  }

  /** Client version check → maintenance / forced-update payload. */
  @SubscribeMessage('undermaintainance:get-status')
  async checkMaintainanceStatus(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      UnderMaintenanceStatusDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    await this.socketService.checkUnderMaintainanceStatus(client, validated);
    return { ok: true };
  }

  /** Validate payload and delegate outbound friend request to FriendReqService. */
  @SubscribeMessage('friend:request:send')
  async sentFriendReq(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      FriendRequestSendDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'friend-request-send',
      SOCKET_RATE_LIMITS.friendRequest.limit,
      SOCKET_RATE_LIMITS.friendRequest.windowSeconds,
    );
    if (!allowed) return { ok: false };

    if (!this.server) {
      throw new InternalServerErrorException('Socket server not found!');
    }

    const result = await this.friendService.sentFriendReq(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  /** Accept a pending friend request and notify both parties over sockets. */
  @SubscribeMessage('friend:request:accept')
  async invitationAccepted(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      FriendRequestRespondDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'friend-request-accept',
      SOCKET_RATE_LIMITS.friendRequest.limit,
      SOCKET_RATE_LIMITS.friendRequest.windowSeconds,
    );
    if (!allowed) return { ok: false };

    if (this.server) {
      await this.friendService.friendReqAccepted(
        client,
        this.server,
        validated,
      );
    } else {
      throw new InternalServerErrorException('Socket server not found!');
    }
    return { ok: true };
  }

  /** Reject a friend request with the same delivery path as accept. */
  @SubscribeMessage('friend:request:reject')
  async invitationRejected(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      FriendRequestRespondDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'friend-request-reject',
      SOCKET_RATE_LIMITS.friendRequest.limit,
      SOCKET_RATE_LIMITS.friendRequest.windowSeconds,
    );
    if (!allowed) return { ok: false };

    if (this.server) {
      await this.friendService.friendReqRejected(
        client,
        this.server,
        validated,
      );
    } else {
      throw new InternalServerErrorException('Socket server not found!');
    }
    return { ok: true };
  }

  /** Send a match room invite to an online friend or recent player (Redis-backed). */
  @SubscribeMessage('room:invite:send')
  async sendRoomInvite(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      RoomInviteSendDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'room-invite-send',
      SOCKET_RATE_LIMITS.roomInvite.limit,
      SOCKET_RATE_LIMITS.roomInvite.windowSeconds,
    );
    if (!allowed) return { ok: false };

    if (!this.server) {
      throw new InternalServerErrorException('Socket server not found!');
    }

    const result = await this.roomInviteService.sendRoomInvite(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  /** Accept or decline a room invite; notifies sender and clears Redis invite. */
  @SubscribeMessage('room:invite:respond')
  async respondRoomInvite(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      RoomInviteRespondDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'room-invite-respond',
      SOCKET_RATE_LIMITS.roomInvite.limit,
      SOCKET_RATE_LIMITS.roomInvite.windowSeconds,
    );
    if (!allowed) return { ok: false };

    if (!this.server) {
      throw new InternalServerErrorException('Socket server not found!');
    }

    const result = await this.roomInviteService.respondRoomInvite(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  /** Refresh friend:online:snapshot for the connected client (rate limited). */
  @SubscribeMessage('friend:online:get')
  async getOnlineFriends(client: Socket) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const allowed = await this.enforceRateLimit(
      client,
      'friend-online-get',
      SOCKET_RATE_LIMITS.friendOnlineGet.limit,
      SOCKET_RATE_LIMITS.friendOnlineGet.windowSeconds,
    );
    if (!allowed) return { ok: false };

    await this.socketService.emitOnlineFriendSnapshot(client);
    return { ok: true };
  }

  /** Online crew members for the realtime board. Also joins `crew:{crewId}`. */
  @SubscribeMessage('crew:members:get')
  async getCrewMembers(client: Socket) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const allowed = await this.enforceRateLimit(
      client,
      'crew-members-get',
      SOCKET_RATE_LIMITS.crewMembersGet.limit,
      SOCKET_RATE_LIMITS.crewMembersGet.windowSeconds,
    );
    if (!allowed) return { ok: false };

    const sent = await this.socketService.emitCrewMembersSnapshot(client);
    if (!sent) {
      await this.emitLocalizedMessage(client, 404, 'common.NotInCrew');
      return { ok: false, status: 404 };
    }

    return { ok: true };
  }

  /** Player asks to join a public crew, or a private crew found by crew code. */
  @SubscribeMessage('crew:join:request')
  async requestCrewJoin(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      CrewJoinRequestDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'crew-join-request',
      SOCKET_RATE_LIMITS.crewJoin.limit,
      SOCKET_RATE_LIMITS.crewJoin.windowSeconds,
    );
    if (!allowed) return { ok: false };

    return this.crewJoinRequestService.sendJoinRequest(
      client,
      validated.crewId,
    );
  }

  /** Leader or Officer accepts or rejects a join request. */
  @SubscribeMessage('crew:join:respond')
  async respondCrewJoin(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      CrewJoinRespondDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'crew-join-respond',
      SOCKET_RATE_LIMITS.crewJoin.limit,
      SOCKET_RATE_LIMITS.crewJoin.windowSeconds,
    );
    if (!allowed) return { ok: false };

    return this.crewJoinRequestService.respondJoinRequest(
      client,
      validated.requestId,
      validated.accept,
    );
  }

  /** Leader or Officer invites a friend or recent player. */
  @SubscribeMessage('crew:invite:send')
  async sendCrewInvite(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      CrewInviteSendDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'crew-invite-send',
      SOCKET_RATE_LIMITS.crewJoin.limit,
      SOCKET_RATE_LIMITS.crewJoin.windowSeconds,
    );
    if (!allowed) return { ok: false };

    return this.crewJoinRequestService.sendInvite(client, validated.playerId);
  }

  /** Invited player accepts or declines. */
  @SubscribeMessage('crew:invite:respond')
  async respondCrewInvite(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      CrewInviteRespondDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'crew-invite-respond',
      SOCKET_RATE_LIMITS.crewJoin.limit,
      SOCKET_RATE_LIMITS.crewJoin.windowSeconds,
    );
    if (!allowed) return { ok: false };

    return this.crewJoinRequestService.respondInvite(
      client,
      validated.requestId,
      validated.accept,
    );
  }

  /** Update in-game/menu live status persisted on the user document. */
  @SubscribeMessage('player:status:set')
  async setPlayerStatus(client: Socket, payload: unknown) {
    if (!(await this.requireSocketUser(client))) {
      return { ok: false, status: 401 };
    }

    const validated = await validateSocketPayload(
      client,
      PlayerStatusSetDto,
      payload,
      await this.msg(client, 'common.InvalidSocketPayload'),
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'player-status-set',
      SOCKET_RATE_LIMITS.playerStatusSet.limit,
      SOCKET_RATE_LIMITS.playerStatusSet.windowSeconds,
    );
    if (!allowed) return { ok: false };

    const ok = await this.socketService.setPlayerLiveStatus(
      client,
      validated.live_status,
    );
    return { ok };
  }

  private async msg(client: Socket, key: string): Promise<string> {
    const userId = client.data?.user as string | undefined;
    const lang = userId
      ? await this.gameSettingService.getUserLang(userId)
      : Language.ENGLISH;
    return this.localService.translateByI18(key, lang);
  }

  @SubscribeMessage('plate-auction:subscribe-live')
  async subscribePlateAuctionLive(client: Socket) {
    const allowed = await this.enforceRateLimit(
      client,
      'plate-auction-subscribe-live',
      SOCKET_RATE_LIMITS.plateAuctionSubscribe.limit,
      SOCKET_RATE_LIMITS.plateAuctionSubscribe.windowSeconds,
    );

    if (!allowed) return { ok: false };

    await this.socketService.joinPlateAuctionLiveRoom(client);

    return {
      ok: true,
      room: this.socketService.getPlateAuctionLiveRoom(),
    };
  }

  @SubscribeMessage('plate-auction:unsubscribe-live')
  async unsubscribePlateAuctionLive(client: Socket) {
    await this.socketService.leavePlateAuctionLiveRoom(client);
    return { ok: true };
  }

  @SubscribeMessage('plate-auction:subscribe')
  async subscribePlateAuction(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      PlateAuctionSubscribeDto,
      payload,
    );
    if (!validated) return { ok: false };

    const allowed = await this.enforceRateLimit(
      client,
      'plate-auction-subscribe',
      SOCKET_RATE_LIMITS.plateAuctionSubscribe.limit,
      SOCKET_RATE_LIMITS.plateAuctionSubscribe.windowSeconds,
    );
    if (!allowed) return { ok: false };

    await this.socketService.joinPlateAuctionRoom(client, validated.auctionId);
    return {
      ok: true,
      room: this.socketService.getPlateAuctionRoom(validated.auctionId),
    };
  }

  @SubscribeMessage('plate-auction:unsubscribe')
  async unsubscribePlateAuction(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      PlateAuctionSubscribeDto,
      payload,
    );
    if (!validated) return { ok: false };

    await this.socketService.leavePlateAuctionRoom(client, validated.auctionId);
    return { ok: true };
  }
}
