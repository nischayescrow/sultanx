import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  forwardRef,
  Inject,
  InternalServerErrorException,
} from '@nestjs/common';
import { SocketService } from './socket.service';
import { FriendReqService } from '@/modules/friend-req/friend-req.service';
import { RoomInviteService } from '@/modules/room-invite/room-invite.service';
import { RedisService } from '../redis/redis.service';
import { getSocketAllowedOrigins } from '../redis/presence.constants';
import { validateSocketPayload } from './socket-payload.util';
import {
  FriendRequestRespondDto,
  FriendRequestSendDto,
  PlateAuctionSubscribeDto,
  PlayerStatusSetDto,
  RoomInviteRespondDto,
  RoomInviteSendDto,
  UnderMaintenanceStatusDto,
} from './dto/socket-events.dto';

const SOCKET_RATE_LIMITS = {
  friendRequest: { limit: 20, windowSeconds: 60 },
  roomInvite: { limit: 20, windowSeconds: 60 },
  friendOnlineGet: { limit: 30, windowSeconds: 60 },
  plateAuctionSubscribe: { limit: 60, windowSeconds: 60 },
  playerStatusSet: { limit: 60, windowSeconds: 60 },
} as const;

function buildSocketCors() {
  return {
    origin: (
      origin: string | undefined,
      callback: (error: Error | null, allow?: boolean) => void,
    ) => {
      // Native Unity clients often omit Origin.
      if (!origin) {
        callback(null, true);
        return;
      }

      const allowedOrigins = getSocketAllowedOrigins();
      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) {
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
export class SocketGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendService: FriendReqService,
    @Inject(forwardRef(() => RoomInviteService))
    private readonly roomInviteService: RoomInviteService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  @WebSocketServer()
  public server: Server | null = null;

  async handleConnection(client: Socket) {
    try {
      const userId = await this.socketService.authenticateClient(client);
      if (!userId) return;

      await this.socketService.registerConnection(client, userId);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async handleDisconnect(client: Socket) {
    try {
      await this.socketService.unregisterConnection(client);
    } catch (error) {
      console.log(error);
      client?.disconnect();
    }
  }

  private async enforceRateLimit(
    client: Socket,
    action: string,
    limit: number,
    windowSeconds: number,
  ): Promise<boolean> {
    const userId = client.data.user;
    if (!userId) {
      client.emit('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      return false;
    }

    const allowed = await this.redisService.checkRateLimit(
      `socket:rate:${action}:${userId}`,
      limit,
      windowSeconds,
    );

    if (!allowed) {
      client.emit('message', {
        status: 429,
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please try again later.',
      });
    }

    return allowed;
  }

  @SubscribeMessage('undermaintainance:get-status')
  async checkMaintainanceStatus(client: Socket, payload: unknown) {
    if (!client.data.user) {
      return { ok: true };
    }

    const validated = await validateSocketPayload(
      client,
      UnderMaintenanceStatusDto,
      payload,
    );
    if (!validated) return { ok: false };

    await this.socketService.checkUnderMaintainanceStatus(client, validated);
    return { ok: true };
  }

  @SubscribeMessage('friend:request:send')
  async sentFriendReq(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      FriendRequestSendDto,
      payload,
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
      throw new InternalServerErrorException('Socket server do not found!');
    }

    const result = await this.friendService.sentFriendReq(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  @SubscribeMessage('friend:request:accept')
  async invitationAccepted(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      FriendRequestRespondDto,
      payload,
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
      throw new InternalServerErrorException('Socket server do not found!');
    }
    return { ok: true };
  }

  @SubscribeMessage('friend:request:reject')
  async invitationRejected(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      FriendRequestRespondDto,
      payload,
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
      throw new InternalServerErrorException('Socket server do not found!');
    }
    return { ok: true };
  }

  @SubscribeMessage('room:invite:send')
  async sendRoomInvite(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      RoomInviteSendDto,
      payload,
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
      throw new InternalServerErrorException('Socket server do not found!');
    }

    const result = await this.roomInviteService.sendRoomInvite(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  @SubscribeMessage('room:invite:respond')
  async respondRoomInvite(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      RoomInviteRespondDto,
      payload,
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
      throw new InternalServerErrorException('Socket server do not found!');
    }

    const result = await this.roomInviteService.respondRoomInvite(
      client,
      this.server,
      validated,
    );
    return { ok: result.ok, status: result.status };
  }

  @SubscribeMessage('friend:online:get')
  async getOnlineFriends(client: Socket) {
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

  @SubscribeMessage('player:status:set')
  async setPlayerStatus(client: Socket, payload: unknown) {
    const validated = await validateSocketPayload(
      client,
      PlayerStatusSetDto,
      payload,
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
