import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Socket } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway } from './socket.gateway';
import { RedisService } from '../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { AuthService } from '../auth/auth.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { FriendReqService } from '../friend-req/friend-req.service';
import { UserWithEqpInvDocType } from '../user/types/user.type';

@Injectable()
export class SocketService {
  constructor(
    private readonly clientConfigService: ClientConfigService,
    @Inject(forwardRef(() => SocketGateway))
    private readonly socketGateway: SocketGateway,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(TokenService) private readonly tokenService: TokenService,
    @Inject(forwardRef(() => AuthService))
    private readonly authService: AuthService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
  ) {}

  async authenticateClient(client: Socket): Promise<string | null> {
    const token =
      client.handshake?.auth?.token || client.handshake?.headers?.auth;

    console.log(
      'token: ',
      token ? String(token).slice(0, 10) + '...' : 'missing',
    );

    if (!token) {
      client.emit('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      client.disconnect();
      return null;
    }

    const tokenDecoded = await this.tokenService.verifyAccessToken(
      String(token),
    );

    // console.log('tokenDecoded: ', tokenDecoded);

    if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
      client.emit('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      client.disconnect();
      return null;
    }

    const isValidSession = await this.authService.verifySession(
      tokenDecoded.session_id,
      tokenDecoded.user_id,
    );

    // console.log('isValidSession: ', isValidSession);

    if (!isValidSession) {
      client.emit('message', {
        status: 401,
        message: 'No active session, please login again!',
      });
      client.disconnect();
      return null;
    }

    return String(tokenDecoded.user_id);
  }

  async registerConnection(client: Socket, userId: string): Promise<void> {
    client.data.user = userId;

    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server do not found!');
    }

    const userRoom = this.getUserRoom(userId);
    await client.join(userRoom);

    const previousSocketId = await this.redisService.replaceSocketSession(
      userId,
      client.id,
    );

    if (previousSocketId && previousSocketId !== client.id) {
      // `except` is carried inside the adapter's disconnect request, so the
      // pub/sub copy that arrives later cannot evict this socket.
      this.socketGateway.server
        .in(userRoom)
        .except(client.id)
        .disconnectSockets(true);
      console.log('Old socket disconnected: ', previousSocketId);
    }

    void this.userService
      .updateById(userId, {
        liveStatus: UserLiveStatus.ONLINE,
      })
      .catch((error) =>
        console.log('Failed to persist user online status', error),
      );

    console.log(`Client connected:User:${userId} `, 'socketId:', client.id);

    client.emit('message', {
      status: 202,
    });

    const presenceResults = await Promise.allSettled([
      this.emitOnlineFriendSnapshot(client),
      this.emitFriendPresenceChange(userId, true),
    ]);

    presenceResults.forEach((result) => {
      if (result.status === 'rejected') {
        console.log('Failed to initialize friend presence', result.reason);
      }
    });
  }

  async unregisterConnection(client: Socket): Promise<void> {
    const userId = client.data.user;

    if (userId) {
      const ownsSession = await this.redisService.clearSocketSessionIfOwned(
        userId,
        client.id,
      );

      if (ownsSession) {
        void this.userService
          .updateById(userId, {
            liveStatus: UserLiveStatus.OFFLINE,
          })
          .catch((error) =>
            console.log('Failed to persist user offline status', error),
          );

        await this.emitFriendPresenceChange(userId, false);
      }

      console.log(
        `Client disconnected:User:${userId}`,
        'socketId:',
        client.id,
        'sessionOwner:',
        ownsSession,
      );
    }

    delete client.data.user;
  }

  async disconnectByUserId(userId: string): Promise<void> {
    this.socketGateway.server
      ?.in(this.getUserRoom(userId))
      .disconnectSockets(true);
  }

  broadcast(event: string, payload: unknown): void {
    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server do not found!');
    }

    this.socketGateway.server.emit(event, payload);
  }

  async emitOnlineFriendSnapshot(client: Socket): Promise<void> {
    const userId = client.data.user;
    if (!userId) return;

    const friendIds = await this.friendReqService.getAllFriendIds(userId);
    const onlineFriendIds =
      await this.redisService.getConnectedUserIds(friendIds);
    const friends = await this.friendReqService.getFriendPresenceProfiles(
      userId,
      onlineFriendIds,
    );

    friends.forEach((friend) => this.markOnline(friend));

    const version = await this.redisService.incr(
      `friendPresence:snapshotVersion:${userId}`,
    );

    client.emit('friend:online:snapshot', {
      version,
      onlineCount: friends.length,
      totalFriends: friendIds.length,
      friends,
    });
  }

  private async emitFriendPresenceChange(
    userId: string,
    online: boolean,
  ): Promise<void> {
    if (!this.socketGateway.server) return;

    const version = await this.redisService.incr(
      `friendPresence:version:${userId}`,
    );
    const friendIds = await this.friendReqService.getAllFriendIds(userId);
    const onlineFriendIds =
      await this.redisService.getConnectedUserIds(friendIds);

    if (onlineFriendIds.length === 0) return;

    const languageGroups =
      await this.friendReqService.groupUserIdsByLanguage(onlineFriendIds);

    await Promise.all(
      [...languageGroups.entries()].map(async ([language, recipientIds]) => {
        const rooms = recipientIds.map((id) => this.getUserRoom(id));

        if (!online) {
          this.socketGateway.server?.to(rooms).emit('friend:presence:changed', {
            version,
            online: false,
            friend: { id: userId },
          });
          return;
        }

        const profile = await this.friendReqService.getPresenceProfile(
          userId,
          language,
        );

        if (!profile) return;

        this.socketGateway.server?.to(rooms).emit('friend:presence:changed', {
          version,
          online: true,
          friend: this.markOnline(profile),
        });
      }),
    );
  }

  /**
   * A brand new friendship makes each player eligible for the other's online
   * box, so both sides get an online delta instead of waiting for a reconnect.
   */
  async emitFriendshipAccepted(
    senderId: string,
    receiverId: string,
  ): Promise<void> {
    try {
      const connected = new Set(
        await this.redisService.getConnectedUserIds([senderId, receiverId]),
      );

      await Promise.all([
        this.emitNewFriendTo(senderId, receiverId, connected),
        this.emitNewFriendTo(receiverId, senderId, connected),
      ]);
    } catch (error) {
      console.log('Failed to emit new friend presence', error);
    }
  }

  private async emitNewFriendTo(
    recipientId: string,
    newFriendId: string,
    connected: Set<string>,
  ): Promise<void> {
    if (!this.socketGateway.server) return;
    if (!connected.has(recipientId) || !connected.has(newFriendId)) return;

    const [profiles, version] = await Promise.all([
      this.friendReqService.getFriendPresenceProfiles(recipientId, [
        newFriendId,
      ]),
      this.redisService.incr(`friendPresence:version:${newFriendId}`),
    ]);

    const [profile] = profiles;
    if (!profile) return;

    this.socketGateway.server
      .to(this.getUserRoom(recipientId))
      .emit('friend:presence:changed', {
        version,
        online: true,
        friend: this.markOnline(profile),
      });
  }

  /**
   * Unfriending drops each player from the other's online box, so both sides get
   * an offline delta even though the removed player may still be connected.
   */
  async emitFriendshipRemoved(userId: string, friendId: string): Promise<void> {
    try {
      const connected = new Set(
        await this.redisService.getConnectedUserIds([userId, friendId]),
      );

      await Promise.all([
        this.emitRemovedFriendTo(userId, friendId, connected),
        this.emitRemovedFriendTo(friendId, userId, connected),
      ]);
    } catch (error) {
      console.log('Failed to emit removed friend presence', error);
    }
  }

  private async emitRemovedFriendTo(
    recipientId: string,
    removedFriendId: string,
    connected: Set<string>,
  ): Promise<void> {
    if (!this.socketGateway.server) return;
    if (!connected.has(recipientId)) return;

    const version = await this.redisService.incr(
      `friendPresence:version:${removedFriendId}`,
    );

    this.socketGateway.server
      .to(this.getUserRoom(recipientId))
      .emit('friend:presence:changed', {
        version,
        online: false,
        friend: { id: removedFriendId },
      });
  }

  private getUserRoom(userId: string): string {
    return `user:${userId}`;
  }

  /** Redis owns presence, so a lagging Mongo `liveStatus` must not read offline. */
  private markOnline(profile: UserWithEqpInvDocType): UserWithEqpInvDocType {
    if (profile.live_status === UserLiveStatus.OFFLINE) {
      profile.live_status = UserLiveStatus.ONLINE;
    }

    return profile;
  }

  async checkUnderMaintainanceStatus(
    client: Socket,
    payload: { version: number },
  ) {
    try {
      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(
          payload.version,
          client.data.user,
        );

      if (client)
        client.emit('undermaintainance:status', {
          id: String(findMaintainanceStatus.data._id),
          clientBuildVersion: findMaintainanceStatus.data.clientBuildVersion,
          updateRequired: findMaintainanceStatus.data.updateRequired,
          underMaintenance: {
            currentStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
            message: findMaintainanceStatus.data.underMaintenance.message,
            upcomingStatus:
              findMaintainanceStatus.data.underMaintenance.currentStatus,
          },
        });
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async emitUnfriend(user_id: string) {
    try {
      if (this.socketGateway.server) {
        this.socketGateway.server
          .to(this.getUserRoom(user_id))
          .emit('friend:list:update', { friendListUpdated: true });
      }
    } catch (error) {
      console.log(error);
    }
  }
}
