import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FriendReqRepository } from './repository/friend-req.repository';
import { UserService } from '../user/user.service';
import { FriendReq } from './schemas/friend-req.schema';
import {
  CreateFriendReqDto,
  UpdateFriendReqDto,
} from './dto/create-friend-req.dto';
import { Server, Socket } from 'socket.io';
import { SocketService } from '../socket/socket.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { UserWithEqpInvDocType } from '../user/types/user.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { FriendReqSocketResult } from './types/friend-req.type';
import { ModuleRef } from '@nestjs/core';
import { FriendsService } from './friends.service';

/** M10 codes → the i18n keys the shipped client already shows. */
const LEGACY_SOCKET_KEYS: Record<string, string> = {
  PLAYER_NOT_FOUND: 'common.ReceiverNotFound',
  FRIEND_SELF: 'common.CannotFriendSelf',
  ALREADY_FRIENDS: 'common.AlreadyFriends',
  REQUEST_PENDING: 'common.FriendRequestPending',
  FRIEND_CAP: 'common.FriendLimitReached',
  FRIEND_CAP_OTHER: 'common.OtherFriendLimitReached',
  REQUEST_NOT_FOUND: 'common.FriendRequestNotFound',
  FRIEND_REQUEST_FORBIDDEN: 'common.CannotRespondFriendRequest',
};

/** Accepted friends only. Pending requests do not count toward the cap. */
export const MAX_FRIENDS = 200;

@Injectable()
export class FriendReqService {
  constructor(
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly friendReqRepo: FriendReqRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /**
   * The M10 rules live in `FriendsModule`, registered after this module;
   * resolved on first use to keep the module graph acyclic.
   */
  private get friends(): FriendsService {
    return this.moduleRef.get(FriendsService, { strict: false });
  }

  /** Persists a pending friend request and busts related Redis caches for both users. */
  async create(createFriendReqDto: CreateFriendReqDto) {
    try {
      const created = await this.friendReqRepo.create({
        senderId: createFriendReqDto.senderId,
        receiverId: createFriendReqDto.receiverId,
      });

      await this.invalidateFriendReqCaches(
        String(createFriendReqDto.senderId),
        String(createFriendReqDto.receiverId),
        String(created.id ?? (created as any)._id),
      );

      const userLang = await this.gameSettingService.getUserLang(
        String(createFriendReqDto.senderId),
      );

      return {
        message: this.localService.translateByI18(
          'common.FriendRequestCreatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Clears cached friend-req lists so search ignoreUsers stays in sync. */
  async invalidateFriendReqCaches(
    senderId: string,
    receiverId: string,
    requestId?: string,
  ): Promise<void> {
    const dels: Promise<unknown>[] = [
      this.redisService.del(`friendReqData:user:${receiverId}`),
      this.redisService.del(`friendReqData:user:${senderId}`),
      this.invalidateFriendIdsCache(receiverId),
      this.invalidateFriendIdsCache(senderId),
    ];

    if (requestId) {
      dels.push(this.redisService.del(`friendReqData:${requestId}`));
    }

    await Promise.all(dels);
  }

  /** Loads one friend-request document by id, using Redis when no projection is requested. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<FriendReq> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `friendReqData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<FriendReq> = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findReq = await this.friendReqRepo.findById(id, projection);

      if (!findReq) {
        console.log('Request do not found!', id);
        throw new NotFoundException('Request do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`friendReqData:${id}`, findReq);
      }

      return { data: findReq };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns all friend-request rows where the user is sender or receiver (cached when unprojected). */
  async findByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<FriendReq>[] }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `friendReqData:user:${user_id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<FriendReq>[] = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const findReq = await this.friendReqRepo.findByUserId(
        user_id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`friendReqData:user:${user_id}`, findReq);
      }

      return { data: findReq };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Applies DTO fields to a request and clears Redis keys tied to that request and both parties. */
  async update(id: string, updateFriendReqDto: UpdateFriendReqDto) {
    try {
      const findReq = await this.findById(id);

      await Promise.all([
        this.friendReqRepo.update(id, updateFriendReqDto),
        //remove data from redis
        this.redisService.del(`friendReqData:${id}`),
        this.redisService.del(
          `friendReqData:user:${String(findReq.data.receiverId)}`,
        ),
        this.redisService.del(
          `friendReqData:user:${String(findReq.data.senderId)}`,
        ),
        this.invalidateFriendIdsCache(String(findReq.data.receiverId)),
        this.invalidateFriendIdsCache(String(findReq.data.senderId)),
      ]);

      const userLang = await this.gameSettingService.getUserLang(
        String(findReq.data.senderId),
      );

      return {
        message: this.localService.translateByI18(
          'common.FriendRequestUpdatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes a friend request from Mongo and invalidates all related cache entries. */
  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findReq = await this.findById(id);

      await Promise.all([
        this.friendReqRepo.delete(String(findReq.data._id)),
        //remove data from redis
        this.redisService.del(`friendReqData:${id}`),
        this.redisService.del(
          `friendReqData:user:${String(findReq.data.receiverId)}`,
        ),
        this.redisService.del(
          `friendReqData:user:${String(findReq.data.senderId)}`,
        ),
        this.invalidateFriendIdsCache(String(findReq.data.receiverId)),
        this.invalidateFriendIdsCache(String(findReq.data.senderId)),
      ]);

      const userLang = await this.gameSettingService.getUserLang(
        String(findReq.data.senderId),
      );

      return {
        message: this.localService.translateByI18(
          'common.FriendRequestDeletedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes every friend-request document involving the given user (account cleanup). */
  async deleteByUserId(user_id: string) {
    try {
      const findDocs = await this.friendReqRepo.findByUserId(user_id);

      await Promise.all(
        findDocs.map((doc) => this.deleteById(String(doc._id))),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Builds the authenticated user's friend list with equipped inventory and localized profile data. */
  async getAllFriend(user_id: string) {
    let friends: string[] = [];

    try {
      friends = await this.loadFriendIds(user_id);

      const userLang = await this.gameSettingService.getUserLang(user_id);
      const data = await this.userService.getUsersWithEqpInventory(
        friends,
        userLang,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns Mongo user ids for accepted friends only (Redis-backed when available). */
  async getAllFriendIds(user_id: string): Promise<string[]> {
    try {
      return await this.loadFriendIds(user_id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Redis key for the cached accepted-friend id list. */
  private friendIdsCacheKey(userId: string): string {
    return `friendReqData:user:friends:${userId}`;
  }

  /** Redis key bumped on every accept, remove, or other friend-list change. */
  private friendIdsVersionKey(userId: string): string {
    return `friendReqData:user:friends:ver:${userId}`;
  }

  /** Drops the cached id list and bumps its version so an in-flight read cannot write it back. */
  private invalidateFriendIdsCache(userId: string): Promise<void> {
    return this.redisService.bumpVersionAndDelete(
      this.friendIdsVersionKey(userId),
      this.friendIdsCacheKey(userId),
    );
  }

  /**
   * Accepted friend ids. A cached `[]` is ignored. A non-empty list is saved
   * only when the version captured before the database read is still current.
   */
  private async loadFriendIds(userId: string): Promise<string[]> {
    const versionKey = this.friendIdsVersionKey(userId);
    const listKey = this.friendIdsCacheKey(userId);
    const versionAtStart = (await this.redisService.get(versionKey)) ?? '';
    const cachedIds = this.parseNonEmptyFriendIds(
      await this.redisService.get(listKey),
    );

    let versionForFill = versionAtStart;
    if (cachedIds) {
      const versionNow = (await this.redisService.get(versionKey)) ?? '';
      if (versionNow === versionAtStart) {
        return cachedIds;
      }
      versionForFill = versionNow;
    }

    const friends = await this.friendReqRepo.getAllFriend(userId);
    if (friends.length === 0) {
      return friends;
    }

    await this.redisService.setJsonIfVersion(
      versionKey,
      versionForFill,
      listKey,
      friends,
    );
    return friends;
  }

  /** Cached friend ids are usable only when the list contains someone. */
  private parseNonEmptyFriendIds(raw: string | null): string[] | null {
    if (!raw) return null;

    try {
      const data: unknown = JSON.parse(raw);
      if (!Array.isArray(data) || data.length === 0) return null;
      return data.map((id) => String(id));
    } catch {
      return null;
    }
  }

  /** Resolves equipped profile rows for friend ids in the viewer's game language. */
  async getFriendPresenceProfiles(
    userId: string,
    friendIds: string[],
  ): Promise<UserWithEqpInvDocType[]> {
    const userLanguage = await this.gameSettingService.getUserLang(userId);
    return await this.userService.getUsersWithEqpInventory(
      friendIds,
      userLanguage,
    );
  }

  /** Loads a single user's equipped profile for presence broadcasts. */
  async getPresenceProfile(
    userId: string,
    language: Language,
  ): Promise<UserWithEqpInvDocType | null> {
    const [profile] = await this.userService.getUsersWithEqpInventory(
      [userId],
      language,
    );
    return profile ?? null;
  }

  /** Partitions user ids by each player's language for localized socket fan-out. */
  async groupUserIdsByLanguage(
    userIds: string[],
  ): Promise<Map<Language, string[]>> {
    const languageByUser = await this.gameSettingService.getUsersLang(userIds);
    const groups = new Map<Language, string[]>();

    userIds.forEach((userId) => {
      const language = languageByUser.get(userId) ?? Language.ENGLISH;
      const group = groups.get(language) ?? [];
      group.push(userId);
      groups.set(language, group);
    });

    return groups;
  }

  /** Lists outgoing pending requests with receiver profile details for the client UI. */
  async getUserSentReqs(user_id: string) {
    try {
      const [requests, userLang] = await Promise.all([
        this.friendReqRepo.getUserSentReqs(user_id),
        this.gameSettingService.getUserLang(user_id),
      ]);

      const data = (
        await Promise.all(
          requests.map(async (rq) => {
            const getReceiver = await this.userService.getUserWithEqpInventory(
              String(rq.receiverId),
              userLang,
            );

            if (!getReceiver) {
              return null;
            }

            return {
              id: rq._id,
              receiver: getReceiver,
              status: rq.status,
              createdAt: rq.createdAt,
              updatedAt: rq.updatedAt,
            };
          }),
        )
      ).filter((rq) => rq !== null);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Lists incoming pending requests with sender profile details for the client UI. */
  async getUserReceivedReqs(user_id: string) {
    try {
      const [requests, userLang] = await Promise.all([
        this.friendReqRepo.getUserReceivedReqs(user_id),
        this.gameSettingService.getUserLang(user_id),
      ]);

      const data = (
        await Promise.all(
          requests.map(async (rq) => {
            const getSender = await this.userService.getUserWithEqpInventory(
              String(rq.senderId),
              userLang,
            );

            if (!getSender) {
              return null;
            }

            return {
              id: rq._id,
              sender: getSender,
              status: rq.status,
              createdAt: rq.createdAt,
              updatedAt: rq.updatedAt,
            };
          }),
        )
      ).filter((rq) => rq !== null);

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Legacy unfriend route: removes an accepted friend only (M10; pending
   * requests are cancelled or rejected instead, Friend System R7).
   */
  async removeFriend(user_id: string, friend_playerId: string) {
    await this.friends.remove(user_id, friend_playerId);
    const userLang = await this.gameSettingService.getUserLang(user_id);
    return {
      message: this.localService.translateByI18(
        'common.FriendRemovedSuccessfully',
        userLang,
      ),
    };
  }

  /** Finds any friend-request row linking two users regardless of direction or status. */
  async checkUsersRelation(
    user1: string,
    user2: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FriendReq> | null> {
    try {
      const findDoc = await this.friendReqRepo.checkUsersRelation(
        user1,
        user2,
        projection,
      );

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Socket `friend:request:send`: the M10 rules in `FriendsService.send`;
   * the result goes back as the legacy `message` event and ack.
   */
  async sentFriendReq(
    client: Socket,
    _server: Server,
    payload: { receiver_id: string },
  ): Promise<FriendReqSocketResult> {
    const userId = client.data?.user ? String(client.data.user) : '';
    if (!userId) {
      await this.emitSocketMessage(client, 401, 'common.Unauthorized');
      return { ok: false, status: 401 };
    }
    try {
      const res = await this.friends.send(userId, payload.receiver_id);
      await this.emitSocketMessage(client, 200, 'common.FriendRequestSent', {
        friends: res.data.status === 'friends',
      });
      return { ok: true, status: 200 };
    } catch (error) {
      return this.emitFriendError(client, error);
    }
  }

  /**
   * Replays PENDING received requests to a freshly connected socket.
   * Covers the intermittent miss where emit hit an empty room while Unity
   * was briefly disconnected (ping timeout / reconnect / background).
   */
  async emitPendingReceivedRequests(client: Socket): Promise<void> {
    const userId = client.data?.user;
    if (!userId) return;

    try {
      const [pending, userLang] = await Promise.all([
        this.friendReqRepo.getUserReceivedReqs(String(userId)),
        this.gameSettingService.getUserLang(String(userId)),
      ]);

      if (!pending.length) return;

      console.log(
        '[friend-req:replay] replaying pending received requests on connect',
        JSON.stringify({
          receiverId: String(userId),
          receiverSocketId: client.id,
          pendingCount: pending.length,
          requestIds: pending.map((rq) => String(rq._id)),
        }),
      );

      await Promise.allSettled(
        pending.map(async (rq) => {
          try {
            const sender = await this.userService.getUserWithEqpInventory(
              String(rq.senderId),
              userLang,
            );
            if (!sender) {
              console.log(
                '[friend-req:replay] skipped request (sender profile missing)',
                JSON.stringify({
                  receiverId: String(userId),
                  requestId: String(rq._id),
                  senderId: String(rq.senderId),
                }),
              );
              return;
            }

            const payload = this.buildFriendRequestReceivedPayload({
              requestId: String(rq._id),
              senderPlayerId: String(sender.id),
              firstName: sender.first_name,
              lastName: sender.last_name,
              rankText: sender.rank_text,
              rankId: sender.rank_id,
              level: sender.level,
              picture: sender.picture,
              eqpAvatarFrame: sender.equipped_avatarFrame,
              eqpNameFrame: sender.equipped_nameFrame,
              eqpAvatar: sender.avatar_id,
              lang: userLang,
            });

            client.emit('friend:request:received', payload);

            console.log(
              '[friend-req:replay] friend:request:received replayed to receiver socket',
              JSON.stringify({
                receiverId: String(userId),
                receiverSocketId: client.id,
                requestId: String(rq._id),
                senderId: String(rq.senderId),
                senderPlayerId: String(sender.id),
                event: 'friend:request:received',
              }),
            );
          } catch (error) {
            console.log(
              '[friend-req:replay] failed to replay single pending request',
              JSON.stringify({
                receiverId: String(userId),
                requestId: String(rq._id),
              }),
              error,
            );
          }
        }),
      );
    } catch (error) {
      console.log('Failed to replay pending friend requests', error);
    }
  }

  /** Resolve i18n string for a user (falls back to English). */
  private async msgForUser(
    userId: string | undefined,
    key: string,
    args?: Record<string, unknown>,
  ): Promise<string> {
    const lang = userId
      ? await this.gameSettingService.getUserLang(String(userId))
      : Language.ENGLISH;
    return this.localService.translateByI18(key, lang, args);
  }

  /** Emit a localized `message` event to the acting socket user. */
  private async emitSocketMessage(
    client: Socket,
    status: number,
    key: string,
    extra?: Record<string, unknown>,
    args?: Record<string, unknown>,
  ): Promise<void> {
    const message = await this.msgForUser(
      client.data?.user ? String(client.data.user) : undefined,
      key,
      args,
    );
    client.emit('message', { status, message, ...extra });
  }

  /** Shapes the `friend:request:received` event payload expected by the Unity client. */
  private buildFriendRequestReceivedPayload(args: {
    requestId: string;
    senderPlayerId: string;
    firstName?: string | null;
    lastName?: string | null;
    rankText?: string | null;
    rankId?: number | null;
    level?: number | null;
    picture?: string | null;
    eqpAvatarFrame?: number;
    eqpNameFrame?: number;
    eqpAvatar?: number;
    lang: Language;
  }) {
    const displayName =
      (args.firstName ?? '') + (args.lastName ? ` ${args.lastName}` : '');
    const name =
      displayName ||
      this.localService.translateByI18('common.APlayer', args.lang);

    return {
      request: {
        id: args.requestId,
        sender: {
          id: args.senderPlayerId,
          first_name: args.firstName ?? null,
          last_name: args.lastName ?? null,
          equipped_avatarFrame: args.eqpAvatarFrame ?? 0,
          equipped_nameFrame: args.eqpNameFrame ?? 0,
          rank_text: args.rankText ?? null,
          rank_id: args.rankId ?? null,
          level: args.level ?? null,
          avatar_id: args.eqpAvatar ?? 0,
          picture: args.picture ?? null,
        },
      },
      message: this.localService.translateByI18(
        'common.FriendRequestReceived',
        args.lang,
        { name },
      ),
    };
  }

  /** Socket `friend:request:accept` (M10 rules in `FriendsService.accept`). */
  async friendReqAccepted(
    client: Socket,
    _server: Server,
    payload: { requestId: string },
  ) {
    try {
      await this.friends.accept(String(client.data.user), payload.requestId);
    } catch (error) {
      await this.emitFriendError(client, error);
    }
  }

  /** Socket `friend:request:reject`: silent, the sender is not told (R6). */
  async friendReqRejected(
    client: Socket,
    _server: Server,
    payload: { requestId: string },
  ) {
    try {
      await this.friends.reject(String(client.data.user), payload.requestId);
    } catch (error) {
      await this.emitFriendError(client, error);
    }
  }

  /** New request → `friend:request:received` to the receiver (replayed on connect if offline). */
  async emitRequestReceived(
    requestId: string,
    senderId: string,
    receiverId: string,
  ): Promise<void> {
    const receiverLang = await this.gameSettingService.getUserLang(receiverId);
    const sender = await this.userService.getUserWithEqpInventory(
      senderId,
      receiverLang,
    );
    if (!sender) return;
    this.socketService.emitToUser(
      receiverId,
      'friend:request:received',
      this.buildFriendRequestReceivedPayload({
        requestId,
        senderPlayerId: String(sender.id),
        firstName: sender.first_name,
        lastName: sender.last_name,
        rankText: sender.rank_text,
        rankId: sender.rank_id,
        level: sender.level,
        picture: sender.picture,
        eqpAvatarFrame: sender.equipped_avatarFrame,
        eqpNameFrame: sender.equipped_nameFrame,
        eqpAvatar: sender.avatar_id,
        lang: receiverLang,
      }),
    );
  }

  /** Legacy `message` for a refused friend action: old i18n keys where they exist, else the M10 code. */
  private async emitFriendError(
    client: Socket,
    error: unknown,
  ): Promise<FriendReqSocketResult> {
    const err = FriendsService.socketError(error);
    if (err.status >= 500) {
      console.log(error);
      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
      return { ok: false, status: 500 };
    }
    // The shipped client reads every refusal as 400 (403 = not your request).
    const status = err.status === 403 ? 403 : 400;
    const key = err.code ? LEGACY_SOCKET_KEYS[err.code] : undefined;
    if (key) {
      await this.emitSocketMessage(client, status, key, { code: err.code });
    } else {
      client.emit('message', { status, code: err.code, message: err.message });
    }
    return { ok: false, status };
  }

  /** Socket handler: pushes the caller's current friend list via `friend:list:update`. */
  async getFriendListReq(client: Socket) {
    try {
      const getFriends = await this.getAllFriend(client.data.user);

      client.emit('friend:list:update', {
        friendListUpdated: true,
        data: getFriends.data,
      });
    } catch (error: any) {
      console.log(error);

      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
    }
  }
}
