import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Socket, Server } from 'socket.io';
import { ClientConfigService } from '../client-config/client-config.service';
import { SocketGateway } from './socket.gateway';
import { RedisService } from '../redis/redis.service';
import { TokenService } from '../auth/token.service';
import { AuthService } from '../auth/auth.service';
import {
  SESSION_REPLACED,
  SESSION_REPLACED_EVENT,
  SessionReplacedPayload,
} from '../auth/session-codes';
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
import { GameSettingService } from '../game-setting/game-setting.service';
import type { AppStatusService } from '../config/app-status.service';
import { APP_STATUS } from '../config/app-status.token';
import {
  CrewMemberService,
  CrewMemberSocketRow,
} from '../crew-member/crew-member.service';

export type ClientAuthResult =
  | { userId: string; sessionId: string }
  | {
      errorMessage: string;
      /** Authentication #26: another device signed in to this account. */
      code?: typeof SESSION_REPLACED;
    };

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
  private readonly logger = new Logger(SocketService.name);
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
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => CrewMemberService))
    private readonly crewMemberService: CrewMemberService,
    @Inject(APP_STATUS)
    private readonly appStatus: AppStatusService,
  ) {}

  /** Localized message for a known user id. */
  private async msgForUser(
    userId: string | undefined,
    key: string,
    args?: Record<string, unknown>,
  ): Promise<string> {
    const lang = userId
      ? await this.gameSettingService.getUserLang(userId)
      : Language.ENGLISH;
    return this.localService.translateByI18(key, lang, args);
  }

  /**
   * Verify access token + Redis session (no emit/disconnect).
   * Used by Socket.IO middleware so auth completes before any event handlers.
   */
  async verifyClientAuth(client: Socket): Promise<ClientAuthResult> {
    const token =
      client.handshake?.auth?.token || client.handshake?.headers?.auth;

    if (!token) {
      return {
        errorMessage: this.localService.translateByI18(
          'common.Unauthorized',
          Language.ENGLISH,
        ),
      };
    }

    const tokenDecoded = await this.tokenService.verifyAccessToken(
      String(token),
    );

    if (!tokenDecoded || !tokenDecoded.session_id || !tokenDecoded.user_id) {
      return {
        errorMessage: this.localService.translateByI18(
          'common.Unauthorized',
          Language.ENGLISH,
        ),
      };
    }

    const isValidSession = await this.authService.verifySession(
      tokenDecoded.session_id,
      tokenDecoded.user_id,
    );

    if (!isValidSession) {
      const lang = await this.gameSettingService.getUserLang(
        String(tokenDecoded.user_id),
      );
      const replaced = await this.authService.isSessionReplaced(
        tokenDecoded.session_id,
        tokenDecoded.user_id,
      );
      return {
        errorMessage: this.localService.translateByI18(
          'common.NoActiveSession',
          lang,
        ),
        ...(replaced ? { code: SESSION_REPLACED } : {}),
      };
    }

    return {
      userId: String(tokenDecoded.user_id),
      sessionId: String(tokenDecoded.session_id),
    };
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
          ...(result.code ? { code: result.code } : {}),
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
      throw new InternalServerErrorException('Socket server not found!');
    }

    // Authentication #26: a sign-in elsewhere between the handshake check and this join would miss this socket.
    // It joins its session's room first, then checks: either endReplacedSession finds it there or this does. A
    // replaced socket must never claim presence (that would evict the new device's socket).
    const { session: sessionId } = client.data as { session?: string };
    if (sessionId) {
      await client.join(this.getSessionRoom(sessionId));
      if (await this.authService.isSessionReplaced(sessionId, userId)) {
        this.endReplacedSession(sessionId);
        return;
      }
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

    // Awaited and conditional: an in-flight ONLINE write used to finish after
    // Unity or match-start had already stored IN_ROOM / IN_GAME, so friends
    // sometimes read online for a player who was already in a room.
    await this.userService
      .markOnlineIfOffline(userId)
      .catch((error) =>
        this.logger.warn(`Failed to persist user online status: ${error}`),
      );

    this.logger.debug(
      `Client connected userId=${userId} socketId=${client.id}`,
    );

    client.emit('message', {
      status: 202,
    });

    const presenceTasks: Array<Promise<unknown>> = [
      this.emitOnlineFriendSnapshot(client),
      // Catch up requests that were emitted while this client was briefly
      // out of the Socket.IO room (reconnect / ping timeout / app resume).
      this.friendReqService.emitPendingReceivedRequests(client),
      this.joinCrewRoom(client, userId),
      this.emitCrewMembersSnapshot(client),
    ];

    if (registration.shouldAnnounceOnline) {
      presenceTasks.push(this.emitFriendPresenceChange(userId, true));
      presenceTasks.push(this.emitCrewMemberOnline(userId));
    }

    const presenceResults = await Promise.allSettled(presenceTasks);

    presenceResults.forEach((result) => {
      if (result.status === 'rejected') {
        this.logger.warn(
          `Failed to initialize friend presence: ${result.reason}`,
        );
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

      this.logger.debug(
        `Client disconnected userId=${userId} socketId=${client.id} enteredGrace=${enteredGrace}`,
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

  /**
   * Authentication #26: tell the sockets of a session that a sign-in on another
   * device ended it (SESSION_REPLACED_EVENT), then disconnect them. Only that
   * session's room is addressed, so the new device's socket is never touched.
   * Never throws: a socket problem must not fail the sign-in; the old device
   * then learns it from its next server call.
   */
  endReplacedSession(sessionId: string): void {
    try {
      const payload: SessionReplacedPayload = {
        status: 401,
        code: SESSION_REPLACED,
        session_id: sessionId,
      };
      const room = this.getSessionRoom(sessionId);
      this.socketGateway.server?.to(room).emit(SESSION_REPLACED_EVENT, payload);
      this.socketGateway.server?.in(room).disconnectSockets(true);
    } catch (error) {
      this.logger.warn(`endReplacedSession failed: ${String(error)}`);
    }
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
            this.logger.warn(`Failed to persist user offline status: ${error}`),
          );

        await this.emitFriendPresenceChange(userId, false);
        await this.emitCrewMemberOffline(userId);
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
          this.logger.warn(`Failed to persist user offline status: ${error}`),
        );

      await this.emitFriendPresenceChange(deadline.userId, false);
      await this.emitCrewMemberOffline(deadline.userId);
    }
  }

  /** Emit an event to all connected clients on this namespace. */
  broadcast(event: string, payload: unknown): void {
    if (!this.socketGateway.server) {
      throw new InternalServerErrorException('Socket server not found!');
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
        const playerLabel =
          displayName ||
          this.localService.translateByI18('common.APlayer', language);
        const onlineMessage =
          `${playerLabel} ${this.localService.translateByI18(
            'common.FriendIsOnline',
            language,
          )}`.trim();

        // const onlineMessage =
        //   `${displayName || 'A player'} ${this.localService.translateByI18(
        //     'common.FriendIsOnline',
        //     language,
        //   )}`.trim();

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
      this.logger.warn(`Failed to emit friend profile change: ${error}`);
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
      this.logger.warn(`Failed to emit new friend presence: ${error}`);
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
      this.logger.warn(`Failed to emit removed friend presence: ${error}`);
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

  /** Socket.IO room of one sign-in session (Authentication #26): every socket opened with its tokens. */
  getSessionRoom(sessionId: string): string {
    return `session:${sessionId}`;
  }

  /** Socket.IO room name used for user-targeted emits across instances. */
  getUserRoom(userId: string): string {
    return `user:${userId}`;
  }

  /** Emit one event to a player's user room. No-op when the socket server is down. */
  emitToUser(userId: string, event: string, payload: unknown): void {
    this.socketGateway.server
      ?.to(this.getUserRoom(userId))
      .emit(event, payload);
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
          this.logger.warn(`Failed to refresh presence lease: ${error}`),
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
        message: await this.msgForUser(undefined, 'common.Unauthorized'),
      });
      return false;
    }

    await this.userService.setLiveStatus(userId, liveStatus);
    if (liveStatus === UserLiveStatus.OFFLINE) {
      await this.emitCrewMemberOffline(userId);
    } else {
      await this.emitCrewMemberStatus(userId, liveStatus);
    }
    return true;
  }

  /** Socket.IO room for every member of one crew. */
  crewRoom(crewId: string): string {
    return `crew:${crewId}`;
  }

  /** Join the caller's crew room so roster and presence events reach them. */
  async joinCrewRoom(client: Socket, userId: string): Promise<void> {
    const crewId = await this.crewMemberService.findCrewIdByUserId(userId);
    if (!crewId) return;
    await client.join(this.crewRoom(crewId));
  }

  /**
   * Online-only crew board for this socket, with a per-player version.
   * Returns false when the player is not in a crew.
   */
  async emitCrewMembersSnapshot(client: Socket): Promise<boolean> {
    const userId = client.data.user as string | undefined;
    if (!userId) return false;

    const snapshot = await this.crewMemberService.buildSnapshot(userId);
    if (!snapshot) return false;

    const version = await this.redisService.incr(
      `crewPresence:version:${userId}`,
    );
    client.emit('crew:members:snapshot', { version, ...snapshot });
    await client.join(this.crewRoom(snapshot.crewId));
    return true;
  }

  /** Tell other online crew members to add this player to the board. */
  async emitCrewMemberOnline(userId: string): Promise<void> {
    try {
      const roster = await this.crewMemberService.getRoster(userId);
      if (!roster) return;

      const connected = await this.redisService.getConnectedUserIds(
        roster.memberUserIds,
      );
      if (!connected.includes(userId)) return;

      await this.emitCrewMemberCard(
        userId,
        connected.filter((id) => id !== userId),
        roster.crewId,
        roster.memberUserIds.length,
        connected.length,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to emit crew member online userId=${userId}: ${error}`,
      );
    }
  }

  /** Tell other online crew members to drop this player from the board. */
  async emitCrewMemberOffline(userId: string): Promise<void> {
    try {
      const roster = await this.crewMemberService.getRoster(userId);
      if (!roster) return;

      const playerId = await this.userService.getPlayerIdByUserId(userId);
      if (!playerId) return;

      const connected = await this.redisService.getConnectedUserIds(
        roster.memberUserIds,
      );
      const others = connected.filter((id) => id !== userId);

      await this.emitCrewDelta(others, {
        crewId: roster.crewId,
        online: false,
        onlineCount: others.length,
        memberCount: roster.memberUserIds.length,
        member: { id: playerId },
      });
    } catch (error) {
      this.logger.warn(
        `Failed to emit crew member offline userId=${userId}: ${error}`,
      );
    }
  }

  /** Patch live status on a member who is already on the online board. */
  async emitCrewMemberStatus(
    userId: string,
    liveStatus: UserLiveStatus,
  ): Promise<void> {
    try {
      const roster = await this.crewMemberService.getRoster(userId);
      if (!roster) return;

      const playerId = await this.userService.getPlayerIdByUserId(userId);
      if (!playerId) return;

      const connected = await this.redisService.getConnectedUserIds(
        roster.memberUserIds,
      );
      if (!connected.includes(userId)) return;

      await this.emitCrewDelta(
        connected.filter((id) => id !== userId),
        {
          crewId: roster.crewId,
          onlineCount: connected.length,
          memberCount: roster.memberUserIds.length,
          member: { id: playerId, live_status: liveStatus },
        },
      );
    } catch (error) {
      this.logger.warn(
        `Failed to emit crew member status userId=${userId}: ${error}`,
      );
    }
  }

  /**
   * A new member who is already connected appears on every other online
   * member's board, and receives the current online snapshot.
   */
  async emitCrewMemberJoined(userId: string): Promise<void> {
    try {
      const roster = await this.crewMemberService.getRoster(userId);
      if (!roster || !this.socketGateway.server) return;

      const connected = await this.redisService.getConnectedUserIds(
        roster.memberUserIds,
      );
      if (!connected.includes(userId)) return;

      await this.socketGateway.server
        .in(this.getUserRoom(userId))
        .socketsJoin(this.crewRoom(roster.crewId));
      await this.emitCrewMembersSnapshotToUser(userId);
      await this.emitCrewMemberCard(
        userId,
        connected.filter((id) => id !== userId),
        roster.crewId,
        roster.memberUserIds.length,
        connected.length,
      );
    } catch (error) {
      this.logger.warn(
        `Failed to emit crew member joined userId=${userId}: ${error}`,
      );
    }
  }

  /**
   * Drop a removed member from every online crewmate's board.
   * Call after the membership row is gone. `crewId` is the crew they left.
   */
  async emitCrewMemberRemoved(crewId: string, userId: string): Promise<void> {
    try {
      if (!this.socketGateway.server) return;

      const [memberUserIds, playerId] = await Promise.all([
        this.crewMemberService.listMemberUserIds(crewId),
        this.userService.getPlayerIdByUserId(userId),
      ]);
      if (!playerId) return;

      const remaining = memberUserIds.filter((id) => id !== userId);
      const connected = await this.redisService.getConnectedUserIds(remaining);

      await this.emitCrewDelta(connected, {
        crewId,
        online: false,
        onlineCount: connected.length,
        memberCount: remaining.length,
        member: { id: playerId },
      });

      await this.socketGateway.server
        .in(this.getUserRoom(userId))
        .socketsLeave(this.crewRoom(crewId));
    } catch (error) {
      this.logger.warn(
        `Failed to emit crew member removed userId=${userId}: ${error}`,
      );
    }
  }

  private async emitCrewMembersSnapshotToUser(userId: string): Promise<void> {
    if (!this.socketGateway.server) return;

    const snapshot = await this.crewMemberService.buildSnapshot(userId);
    if (!snapshot) return;

    const version = await this.redisService.incr(
      `crewPresence:version:${userId}`,
    );
    const payload = { version, ...snapshot };
    const sockets = await this.socketGateway.server
      .in(this.getUserRoom(userId))
      .fetchSockets();

    for (const remote of sockets) {
      remote.emit('crew:members:snapshot', payload);
    }
  }

  private async emitCrewMemberCard(
    userId: string,
    recipientIds: string[],
    crewId: string,
    memberCount: number,
    onlineCount: number,
  ): Promise<void> {
    if (recipientIds.length === 0) return;

    const groups = await this.groupUserIdsByLanguage(recipientIds);
    await Promise.all(
      [...groups.entries()].map(async ([language, ids]) => {
        const card = await this.crewMemberService.buildBoardCard(
          userId,
          language,
        );
        if (!card) return;

        await this.emitCrewDelta(ids, {
          crewId,
          online: true,
          onlineCount,
          memberCount,
          member: card,
        });
      }),
    );
  }

  private async emitCrewDelta(
    recipientIds: string[],
    body: {
      crewId: string;
      onlineCount: number;
      memberCount: number;
      online?: boolean;
      member:
        CrewMemberSocketRow | { id: string; live_status?: UserLiveStatus };
    },
  ): Promise<void> {
    if (!this.socketGateway.server || recipientIds.length === 0) return;

    await Promise.all(
      recipientIds.map(async (recipientId) => {
        const version = await this.redisService.incr(
          `crewPresence:version:${recipientId}`,
        );

        this.socketGateway.server
          ?.to(this.getUserRoom(recipientId))
          .emit('crew:member:presence', { version, ...body });
      }),
    );
  }

  private async groupUserIdsByLanguage(
    userIds: string[],
  ): Promise<Map<Language, string[]>> {
    const languageByUser = await this.gameSettingService.getUsersLang(userIds);
    const groups = new Map<Language, string[]>();

    for (const userId of userIds) {
      const language = languageByUser.get(userId) ?? Language.ENGLISH;
      const group = groups.get(language) ?? [];
      group.push(userId);
      groups.set(language, group);
    }

    return groups;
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
          message: await this.msgForUser(
            client.data?.user ? String(client.data.user) : undefined,
            'common.VersionMustBeNumeric',
          ),
        });
        return;
      }

      // Legacy row merged with the version policy and maintenance (P8.2).
      const user = (client.data as { user?: unknown } | undefined)?.user;
      const userId = typeof user === 'string' ? user : undefined;
      const lang = userId
        ? await this.gameSettingService.getUserLang(userId)
        : Language.ENGLISH;
      const status = await this.appStatus.legacySocketStatus(version, lang);
      if (!status) {
        throw new NotFoundException('Client config not found');
      }

      if (client) {
        client.emit('undermaintainance:status', status);
      }
    } catch (error: any) {
      const userId = client.data?.user ? String(client.data.user) : undefined;

      if (error instanceof NotFoundException) {
        client.emit('message', {
          status: 404,
          code: 'CLIENT_CONFIG_NOT_FOUND',
          message: await this.msgForUser(userId, 'common.ClientConfigNotFound'),
        });
        return;
      }

      this.logger.error(`checkUnderMaintainanceStatus failed: ${error}`);

      client.emit('message', {
        status: 500,
        message: await this.msgForUser(userId, 'common.SomethingWentWrong'),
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
      this.logger.warn(`emitUnfriend failed userId=${user_id}: ${error}`);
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

    // One emit to both rooms: Socket.IO sends once to a socket in both rooms.
    this.socketGateway.server
      .to([this.getPlateAuctionRoom(auctionId), this.getPlateAuctionLiveRoom()])
      .emit(event, payload);
  }
}
