import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { Socket, Server } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway } from './socket.gateway';
import { RedisService } from '../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { AuthService } from '../auth/auth.service';
import { UserService } from '../user/user.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { FriendReqService } from '../friend-req/friend-req.service';
import {
  FriendProfileField,
  FriendProfilePatch,
  UserWithEqpInvDocType,
} from '../user/types/user.type';
import {
  getPresenceRefreshMs,
  PresenceDeadlineKind,
  PresenceState,
  presenceLeaseKey,
} from '../redis/presence.constants';
import { Language } from '../game-setting/schemas/game-setting.schema';
import {
  getPlateAuctionLiveRoom,
  getPlateAuctionRoom,
  PLATE_AUCTION_SOCKET_EVENTS,
  PlateAuctionBidUpdatedPayload,
  PlateAuctionEndedPayload,
  PlateAuctionOpenedPayload,
  PlateAuctionTimerExtendedPayload,
} from './types/plate-auction-socket.type';
import { LocalizationService } from '../localization/localization.service';

export type FriendReqReceiverDeliveryStatus =
  'connected' | 'connecting' | 'grace' | 'disconnected';

export type FriendReqReceiverDeliverySnapshot = {
  room: string;
  socketsInRoom: number;
  socketIdsInRoom: string[];
  redisPresence: { socketId: string; state: PresenceState } | null;
  presenceSocketConnected: boolean;
  deliveryStatus: FriendReqReceiverDeliveryStatus;
};

const LOCALIZED_FRIEND_PROFILE_FIELDS = new Set<FriendProfileField>([
  'equipped_title',
  'rank_text',
]);

@Injectable()
export class SocketService {
  private readonly leaseRefreshTimers = new Map<string, NodeJS.Timeout>();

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
    private readonly localService: LocalizationService,
  ) {}

  /**
   * Verify access token + Redis session (no emit/disconnect).
   * Used by Socket.IO middleware so auth completes before any event handlers.
   */
  async verifyClientAuth(
    client: Socket,
  ): Promise<{ userId: string } | { errorMessage: string }> {
    const token =
      client.handshake?.auth?.token || client.handshake?.headers?.auth;

    if (!token) {
      return { errorMessage: 'Unauthorized request!' };
    }

    const tokenDecoded = await this.tokenService.verifyAccessToken(
      String(token),
    );

    if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
      return { errorMessage: 'Unauthorized request!' };
    }

    const isValidSession = await this.authService.verifySession(
      tokenDecoded.session_id,
      tokenDecoded.user_id,
    );

    if (!isValidSession) {
      return { errorMessage: 'No active session, please login again!' };
    }

    return { userId: String(tokenDecoded.user_id) };
  }

  /**
   * Verify access token + session; optionally emit 401 and disconnect on failure.
   * Prefer Socket.IO middleware + {@link verifyClientAuth} for new connections.
   */
  async authenticateClient(
    client: Socket,
    options: { notifyAndDisconnect?: boolean } = {
      notifyAndDisconnect: true,
    },
  ): Promise<string | null> {
    const result = await this.verifyClientAuth(client);

    if ('errorMessage' in result) {
      if (options.notifyAndDisconnect !== false) {
        client.emit('message', {
          status: 401,
          message: result.errorMessage,
        });
        client.disconnect();
      }
      return null;
    }

    return result.userId;
  }

  /** Join user room, claim Redis presence, evict stale socket, fan out online to friends. */
  async registerConnection(client: Socket, userId: string): Promise<void> {
    client.data.user = userId;

    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server do not found!');
    }

    const userRoom = this.getUserRoom(userId);
    await client.join(userRoom);

    const registration = await this.redisService.registerPresence(
      userId,
      client.id,
    );

    if (
      registration.previousSocketId &&
      registration.previousSocketId !== client.id
    ) {
      this.socketGateway.server
        .in(registration.previousSocketId)
        .disconnectSockets(true);
      this.clearLeaseRefreshTimer(registration.previousSocketId);
    }

    this.startLeaseRefreshTimer(userId, client.id);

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

    const presenceTasks: Array<Promise<unknown>> = [
      this.emitOnlineFriendSnapshot(client),
      // Catch up requests that were emitted while this client was briefly
      // out of the Socket.IO room (reconnect / ping timeout / app resume).
      this.friendReqService.emitPendingReceivedRequests(client),
    ];

    if (registration.shouldAnnounceOnline) {
      presenceTasks.push(this.emitFriendPresenceChange(userId, true));
    }

    const presenceResults = await Promise.allSettled(presenceTasks);

    presenceResults.forEach((result) => {
      if (result.status === 'rejected') {
        console.log('Failed to initialize friend presence', result.reason);
      }
    });
  }

  /** Clear lease timer and enter presence grace unless ownership already moved. */
  async unregisterConnection(client: Socket): Promise<void> {
    const userId = client.data.user;
    this.clearLeaseRefreshTimer(client.id);

    if (userId) {
      const enteredGrace = await this.redisService.beginPresenceGrace(
        userId,
        client.id,
      );

      console.log(
        `Client disconnected:User:${userId}`,
        'socketId:',
        client.id,
        'enteredGrace:',
        enteredGrace,
      );
    }

    delete client.data.user;
  }

  /** Force-disconnect every socket in the cross-instance user room. */
  async disconnectByUserId(userId: string): Promise<void> {
    this.socketGateway.server
      ?.in(this.getUserRoom(userId))
      .disconnectSockets(true);
  }

  /** Disconnect one socket id and stop its presence lease refresh loop. */
  async disconnectBySocketId(socketId: string): Promise<void> {
    this.socketGateway.server?.in(socketId).disconnectSockets(true);
    this.clearLeaseRefreshTimer(socketId);
  }

  /**
   * Logout/revoke path: commit offline immediately, notify friends, then drop sockets.
   */
  async finalizeLogoutPresence(userId: string): Promise<void> {
    const owner = await this.redisService.getPresenceOwner(userId);

    if (owner) {
      const finalized = await this.redisService.finalizePresenceOffline(
        userId,
        owner.socketId,
      );

      if (finalized) {
        void this.userService
          .updateById(userId, {
            liveStatus: UserLiveStatus.OFFLINE,
          })
          .catch((error) =>
            console.log('Failed to persist user offline status', error),
          );

        await this.emitFriendPresenceChange(userId, false);
      }

      await this.disconnectBySocketId(owner.socketId);
    }

    await this.disconnectByUserId(userId);
  }

  /** BullMQ reaper entry: expire leases into grace, then finalize grace to offline. */
  async processExpiredPresenceDeadlines(): Promise<void> {
    const deadlines = await this.redisService.listDuePresenceDeadlines(100);

    for (const deadline of deadlines) {
      if (deadline.kind === PresenceDeadlineKind.LEASE) {
        const leaseExists = await this.redisService.exists(
          presenceLeaseKey(deadline.userId, deadline.socketId),
        );

        if (leaseExists) {
          await this.redisService.removePresenceDeadline(
            deadline.userId,
            deadline.socketId,
            deadline.kind,
          );
          continue;
        }

        const started = await this.redisService.beginPresenceGrace(
          deadline.userId,
          deadline.socketId,
        );

        if (!started) {
          await this.redisService.removePresenceDeadline(
            deadline.userId,
            deadline.socketId,
            deadline.kind,
          );
        }
        continue;
      }

      const finalized = await this.redisService.finalizePresenceOffline(
        deadline.userId,
        deadline.socketId,
      );

      await this.redisService.removePresenceDeadline(
        deadline.userId,
        deadline.socketId,
        deadline.kind,
      );

      if (!finalized) continue;

      void this.userService
        .updateById(deadline.userId, {
          liveStatus: UserLiveStatus.OFFLINE,
        })
        .catch((error) =>
          console.log('Failed to persist user offline status', error),
        );

      await this.emitFriendPresenceChange(deadline.userId, false);
    }
  }

  /** Emit an event to all connected clients on this namespace. */
  broadcast(event: string, payload: unknown): void {
    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server do not found!');
    }

    this.socketGateway.server.emit(event, payload);
  }

  /** Send versioned list of friends currently connected in Redis. */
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
      `friendPresence:version:${userId}`,
    );

    client.emit('friend:online:snapshot', {
      version,
      onlineCount: friends.length,
      totalFriends: friendIds.length,
      friends,
    });
  }

  /** Notify online friends when this user goes online (with toast) or offline. */
  async emitFriendPresenceChange(
    userId: string,
    online: boolean,
  ): Promise<void> {
    if (!this.socketGateway.server) return;

    const [friendIds, findUser] = await Promise.all([
      this.friendReqService.getAllFriendIds(userId),
      this.userService.findByIdFullDoc(userId, false, undefined, {
        playerId: 1,
      }),
    ]);

    if (!findUser) return;

    const onlineFriendIds =
      await this.redisService.getConnectedUserIds(friendIds);

    if (onlineFriendIds.length === 0) return;

    const languageGroups =
      await this.friendReqService.groupUserIdsByLanguage(onlineFriendIds);

    await Promise.all(
      [...languageGroups.entries()].map(async ([language, recipientIds]) => {
        if (!online) {
          await Promise.all(
            recipientIds.map(async (recipientId) => {
              const version = await this.redisService.incr(
                `friendPresence:version:${recipientId}`,
              );

              this.socketGateway.server
                ?.to(this.getUserRoom(recipientId))
                .emit('friend:presence:changed', {
                  version,
                  online: false,
                  friend: { id: findUser.playerId },
                });
            }),
          );
          return;
        }

        const profile = await this.friendReqService.getPresenceProfile(
          userId,
          language,
        );

        if (!profile) return;

        const marked = this.markOnline(profile);
        const displayName =
          (marked.first_name ?? '') +
          (marked.last_name ? ` ${marked.last_name}` : '');
        const onlineMessage =
          `${displayName || 'A player'} ${this.localService.translateByI18(
            'common.FriendIsOnline',
            language,
          )}`.trim();

        await Promise.all(
          recipientIds.map(async (recipientId) => {
            const version = await this.redisService.incr(
              `friendPresence:version:${recipientId}`,
            );

            const room = this.getUserRoom(recipientId);
            this.socketGateway.server
              ?.to(room)
              .emit('friend:presence:changed', {
                version,
                online: true,
                friend: marked,
              });
            this.socketGateway.server?.to(room).emit('message', {
              status: 200,
              message: onlineMessage,
            });
          }),
        );
      }),
    );
  }

  /**
   * Push a partial friend snapshot to every connected friend when display
   * fields change. Only `id` + requested fields are included so Unity can
   * patch that friend row in place.
   */
  async emitFriendProfileChanged(
    userId: string,
    fields: FriendProfileField[],
  ): Promise<void> {
    try {
      if (!this.socketGateway.server) return;

      const uniqueFields = [...new Set(fields)].filter(Boolean);
      if (uniqueFields.length === 0) return;

      const friendIds = await this.friendReqService.getAllFriendIds(userId);
      const onlineFriendIds =
        await this.redisService.getConnectedUserIds(friendIds);

      if (onlineFriendIds.length === 0) return;

      const needsLocalization = uniqueFields.some((field) =>
        LOCALIZED_FRIEND_PROFILE_FIELDS.has(field),
      );

      if (!needsLocalization) {
        const profile = await this.friendReqService.getPresenceProfile(
          userId,
          Language.ENGLISH,
        );

        if (!profile) return;

        const friend = this.pickFriendProfileFields(profile, uniqueFields);
        await this.emitFriendProfilePatch(onlineFriendIds, friend);
        return;
      }

      const languageGroups =
        await this.friendReqService.groupUserIdsByLanguage(onlineFriendIds);

      await Promise.all(
        [...languageGroups.entries()].map(async ([language, recipientIds]) => {
          const profile = await this.friendReqService.getPresenceProfile(
            userId,
            language,
          );
          if (!profile) return;

          const friend = this.pickFriendProfileFields(profile, uniqueFields);
          await this.emitFriendProfilePatch(recipientIds, friend);
        }),
      );
    } catch (error) {
      console.log('Failed to emit friend profile change', error);
    }
  }

  /** Increment presence version and emit friend:presence:changed patch per recipient. */
  private async emitFriendProfilePatch(
    recipientIds: string[],
    friend: FriendProfilePatch,
  ): Promise<void> {
    await Promise.all(
      recipientIds.map(async (recipientId) => {
        const version = await this.redisService.incr(
          `friendPresence:version:${recipientId}`,
        );

        this.socketGateway.server
          ?.to(this.getUserRoom(recipientId))
          .emit('friend:presence:changed', {
            version,
            friend,
          });
      }),
    );
  }

  /** Build minimal friend object containing only requested profile fields. */
  private pickFriendProfileFields(
    profile: UserWithEqpInvDocType,
    fields: FriendProfileField[],
  ): FriendProfilePatch {
    const patch: FriendProfilePatch = { id: profile.id };

    for (const field of fields) {
      patch[field] = profile[field] as never;
    }

    return patch;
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

  /** Push new-friend online delta (or totalFriends only) to one connected recipient. */
  private async emitNewFriendTo(
    recipientId: string,
    newFriendId: string,
    connected: Set<string>,
  ): Promise<void> {
    if (!this.socketGateway.server) return;
    if (!connected.has(recipientId)) return;

    const [friendIds, version] = await Promise.all([
      this.friendReqService.getAllFriendIds(recipientId),
      this.redisService.incr(`friendPresence:version:${recipientId}`),
    ]);

    const totalFriends = friendIds.length;

    if (!connected.has(newFriendId)) {
      // Friendship exists, but the new friend is offline — only bump the count.
      this.socketGateway.server
        .to(this.getUserRoom(recipientId))
        .emit('friend:presence:changed', {
          version,
          totalFriends,
        });
      return;
    }

    const profiles = await this.friendReqService.getFriendPresenceProfiles(
      recipientId,
      [newFriendId],
    );
    const [profile] = profiles;

    this.socketGateway.server
      .to(this.getUserRoom(recipientId))
      .emit('friend:presence:changed', {
        version,
        totalFriends,
        ...(profile ? { online: true, friend: this.markOnline(profile) } : {}),
      });
  }

  /**
   * Unfriending drops each player from the other's online box, so both sides get
   * an offline delta even though the removed player may still be connected.
   */
  async emitFriendshipRemoved(userId: string, friendId: string): Promise<void> {
    try {
      const [connectedUsers, userPlayerId, friendPlayerId] = await Promise.all([
        this.redisService.getConnectedUserIds([userId, friendId]),
        this.userService.getPlayerIdByUserId(userId),
        this.userService.getPlayerIdByUserId(friendId),
      ]);

      if (!userPlayerId || !friendPlayerId) {
        return;
      }

      const connected = new Set(connectedUsers);

      await Promise.all([
        this.emitRemovedFriendTo(userId, friendPlayerId, connected),
        this.emitRemovedFriendTo(friendId, userPlayerId, connected),
      ]);
    } catch (error) {
      console.log('Failed to emit removed friend presence', error);
    }
  }

  /** Tell a connected user to drop an unfriended player from their online list. */
  private async emitRemovedFriendTo(
    recipientId: string,
    removedFriendPlayerId: string,
    connected: Set<string>,
  ): Promise<void> {
    if (!this.socketGateway.server) return;
    if (!connected.has(recipientId)) return;

    const [friendIds, version] = await Promise.all([
      this.friendReqService.getAllFriendIds(recipientId),
      this.redisService.incr(`friendPresence:version:${recipientId}`),
    ]);

    this.socketGateway.server
      .to(this.getUserRoom(recipientId))
      .emit('friend:presence:changed', {
        version,
        online: false,
        friend: { id: removedFriendPlayerId },
        totalFriends: friendIds.length,
      });
  }

  /** Socket.IO room name used for user-targeted emits across instances. */
  getUserRoom(userId: string): string {
    return `user:${userId}`;
  }

  /**
   * Snapshot for friend-request live delivery debugging.
   * connected = in user room (will get room emit).
   * connecting = TCP socket up / Redis presence but not yet in user room.
   * grace = disconnect grace window.
   * disconnected = no room members and no live presence.
   */
  async inspectReceiverDeliveryState(
    server: Server,
    userId: string,
  ): Promise<FriendReqReceiverDeliverySnapshot> {
    const room = this.getUserRoom(userId);
    const socketsInRoom = await server.in(room).fetchSockets();
    const socketIdsInRoom = socketsInRoom.map((socket) => socket.id);
    const redisPresence = await this.redisService.getPresenceOwner(userId);

    let presenceSocketConnected = false;
    if (redisPresence?.socketId) {
      const presenceSockets = await server
        .in(redisPresence.socketId)
        .fetchSockets();
      presenceSocketConnected = presenceSockets.length > 0;
    }

    let deliveryStatus: FriendReqReceiverDeliveryStatus = 'disconnected';
    if (socketsInRoom.length > 0) {
      deliveryStatus = 'connected';
    } else if (redisPresence?.state === PresenceState.GRACE) {
      deliveryStatus = 'grace';
    } else if (presenceSocketConnected) {
      deliveryStatus = 'connecting';
    }

    return {
      room,
      socketsInRoom: socketsInRoom.length,
      socketIdsInRoom,
      redisPresence,
      presenceSocketConnected,
      deliveryStatus,
    };
  }

  /** Redis owns presence, so a lagging Mongo `liveStatus` must not read offline. */
  private markOnline(profile: UserWithEqpInvDocType): UserWithEqpInvDocType {
    if (profile.live_status === UserLiveStatus.OFFLINE) {
      profile.live_status = UserLiveStatus.ONLINE;
    }

    return profile;
  }

  /** Periodically extend Redis lease; self-heals if Redis lost presence but socket lives. */
  private startLeaseRefreshTimer(userId: string, socketId: string): void {
    this.clearLeaseRefreshTimer(socketId);

    const timer = setInterval(() => {
      void this.redisService
        .refreshPresenceLease(userId, socketId)
        .then(async (refreshed) => {
          if (refreshed) return;

          // Refresh fails when Redis presence was wiped (grace finished) or
          // another socket took ownership. If THIS socket is still connected,
          // re-register instead of stopping the timer — otherwise Redis stays
          // offline while the client is live and room-targeted events still
          // work but presence-gated fanouts (and older friend-req paths) miss.
          const stillConnected = await this.isLocalSocketConnected(socketId);
          if (!stillConnected) {
            this.clearLeaseRefreshTimer(socketId);
            return;
          }

          await this.redisService.registerPresence(userId, socketId);
        })
        .catch((error) =>
          console.log('Failed to refresh presence lease', error),
        );
    }, getPresenceRefreshMs());

    this.leaseRefreshTimers.set(socketId, timer);
  }

  /** True when this process still has an active Socket.IO connection for the id. */
  private async isLocalSocketConnected(socketId: string): Promise<boolean> {
    if (!this.socketGateway.server) return false;

    const sockets = await this.socketGateway.server.in(socketId).fetchSockets();
    return sockets.length > 0;
  }

  /** Stop lease refresh interval when the socket disconnects or is evicted. */
  private clearLeaseRefreshTimer(socketId: string): void {
    const timer = this.leaseRefreshTimers.get(socketId);
    if (!timer) return;
    clearInterval(timer);
    this.leaseRefreshTimers.delete(socketId);
  }

  /**
   * Unity activity status (menus / match / lobby). Persists Mongo liveStatus and
   * patches connected friends via friend:presence:changed. OFFLINE stays owned
   * by disconnect grace / logout / presence reaper.
   */
  async setPlayerLiveStatus(
    client: Socket,
    liveStatus: UserLiveStatus,
  ): Promise<boolean> {
    const userId = client.data.user as string | undefined;
    if (!userId) {
      client.emit('message', {
        status: 401,
        message: 'Unauthorized request!',
      });
      return false;
    }

    await this.userService.setLiveStatus(userId, liveStatus);
    return true;
  }

  /** Load client-config maintenance flags for the connected user and emit response. */
  async checkUnderMaintainanceStatus(
    client: Socket,
    payload: { version: string },
  ) {
    try {
      const version = Number(payload.version);
      if (!Number.isFinite(version)) {
        client.emit('message', {
          status: 400,
          code: 'INVALID_SOCKET_PAYLOAD',
          message: 'version must be a numeric string',
        });
        return;
      }

      const findMaintainanceStatus =
        await this.clientConfigService.findByVersion(version, client.data.user);

      if (client) {
        client.emit('undermaintainance:status', {
          updateRequired: findMaintainanceStatus.data.updateRequired,
          underMaintenance:
            findMaintainanceStatus.data.underMaintenance.currentStatus,
          message: findMaintainanceStatus.data.underMaintenance.message,
        });
      }
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: 'Something went wrong!',
      });
    }
  }

  /** Tell the user to reload friend list after an unfriend (legacy event). */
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

  getPlateAuctionRoom(auctionId: string): string {
    return getPlateAuctionRoom(auctionId);
  }

  getPlateAuctionLiveRoom(): string {
    return getPlateAuctionLiveRoom();
  }

  async joinPlateAuctionRoom(client: Socket, auctionId: string): Promise<void> {
    await client.join(this.getPlateAuctionRoom(auctionId));
  }

  async leavePlateAuctionRoom(
    client: Socket,
    auctionId: string,
  ): Promise<void> {
    await client.leave(this.getPlateAuctionRoom(auctionId));
  }

  async joinPlateAuctionLiveRoom(client: Socket): Promise<void> {
    await client.join(this.getPlateAuctionLiveRoom());
  }

  async leavePlateAuctionLiveRoom(client: Socket): Promise<void> {
    await client.leave(this.getPlateAuctionLiveRoom());
  }

  emitPlateAuctionBidUpdated(payload: PlateAuctionBidUpdatedPayload): void {
    this.emitPlateAuctionEvent(
      payload.auctionId,
      PLATE_AUCTION_SOCKET_EVENTS.BID_UPDATED,
      payload,
    );
  }

  emitPlateAuctionTimerExtended(
    payload: PlateAuctionTimerExtendedPayload,
  ): void {
    this.emitPlateAuctionEvent(
      payload.auctionId,
      PLATE_AUCTION_SOCKET_EVENTS.TIMER_EXTENDED,
      payload,
    );
  }

  emitPlateAuctionEnded(payload: PlateAuctionEndedPayload): void {
    this.emitPlateAuctionEvent(
      payload.auctionId,
      PLATE_AUCTION_SOCKET_EVENTS.ENDED,
      payload,
    );
  }

  emitPlateAuctionOpened(payload: PlateAuctionOpenedPayload): void {
    this.emitPlateAuctionEvent(
      payload.auctionId,
      PLATE_AUCTION_SOCKET_EVENTS.OPENED,
      payload,
    );
  }

  private emitPlateAuctionEvent(
    auctionId: string,
    event: string,
    payload: unknown,
  ): void {
    if (!this.socketGateway.server) {
      return;
    }

    const server = this.socketGateway.server;
    server.to(this.getPlateAuctionRoom(auctionId)).emit(event, payload);
    server.to(this.getPlateAuctionLiveRoom()).emit(event, payload);
  }
}
