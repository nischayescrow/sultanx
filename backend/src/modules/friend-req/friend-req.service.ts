import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { FriendReqRepository } from './repository/friend-req.repository';
import { UserService } from '../user/user.service';
import { FriendReq, FriendReqStatus } from './schemas/friend-req.schema';
import {
  CreateFriendReqDto,
  UpdateFriendReqDto,
} from './dto/create-friend-req.dto';
import { Server, Socket } from 'socket.io';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { SocketService } from '../socket/socket.service';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import {
  FindByIdFullUserType,
  UserWithEqpInvDocType,
} from '../user/types/user.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { User } from '../user/schemas/user.schema';
import { FriendReqSocketResult } from './types/friend-req.type';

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
    @Inject(forwardRef(() => RecentPlayerService))
    private readonly recentPlayerService: RecentPlayerService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly playerInvService: PlayerInventoryService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
  ) {}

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
  private async invalidateFriendReqCaches(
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

  /** True when this player already has the maximum accepted friends. */
  private async isFriendListFull(userId: string): Promise<boolean> {
    const count = await this.friendReqRepo.countAcceptedFriends(userId);
    return count >= MAX_FRIENDS;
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

  /** Breaks an accepted friendship, clears caches, and notifies both players over sockets. */
  async removeFriend(user_id: string, friend_playerId: string) {
    try {
      const findFriend =
        await this.userService.existsByPlayerId(friend_playerId);

      if (!findFriend) {
        throw new NotFoundException('Friend do not found!');
      }

      const finRelationdDoc = await this.friendReqRepo.checkUsersRelation(
        user_id,
        String(findFriend._id),
      );

      if (!finRelationdDoc) {
        console.log('Friend do not found!', {
          user_id,
          friend: findFriend._id,
        });
        throw new NotFoundException('Friend do not found!');
      }

      await Promise.all([
        this.deleteById(String(finRelationdDoc._id)),
        //remove data from redis
        this.redisService.del(`friendReqData:${finRelationdDoc._id}`),
        this.redisService.del(
          `friendReqData:user:${String(finRelationdDoc.receiverId)}`,
        ),
        this.redisService.del(
          `friendReqData:user:${String(finRelationdDoc.senderId)}`,
        ),
        this.invalidateFriendIdsCache(String(finRelationdDoc.receiverId)),
        this.invalidateFriendIdsCache(String(finRelationdDoc.senderId)),
      ]);

      // Emitted after invalidation so a client refetch cannot read stale friends
      await Promise.all([
        this.socketService.emitUnfriend(String(findFriend._id)),
        this.socketService.emitFriendshipRemoved(
          user_id,
          String(findFriend._id),
        ),
      ]);

      const userLang = await this.gameSettingService.getUserLang(user_id);

      return {
        message: this.localService.translateByI18(
          'common.FriendRemovedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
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

  /** Socket handler: validates players, creates a pending request, and emits to the receiver's room. */
  async sentFriendReq(
    client: Socket,
    server: Server,
    payload: { receiver_id: string },
  ): Promise<FriendReqSocketResult> {
    try {
      if (!client.data.user) {
        throw new UnauthorizedException('User not found!');
      }

      //validate sender and receiver ids & get their data
      let receiver: MongoEntity<User> | null = null;
      const received_playerId: string = payload.receiver_id;

      try {
        receiver = await this.userService.findUserByPlayerId(
          received_playerId,
          { _id: 1 },
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(
            client,
            400,
            'common.InvalidReceiverId',
          );
          return { ok: false, status: 400 };
        }
      }

      if (!receiver) {
        await this.emitSocketMessage(client, 400, 'common.ReceiverNotFound');
        return { ok: false, status: 400 };
      }

      if (String(receiver._id) === String(client.data.user)) {
        await this.emitSocketMessage(client, 400, 'common.CannotFriendSelf');
        return { ok: false, status: 400 };
      }

      //get receiver language
      const receiverLang = await this.gameSettingService.getUserLang(
        String(receiver._id),
      );

      let sender: FindByIdFullUserType | null = null;

      try {
        sender = await this.userService.findByIdFullDoc(
          String(client.data.user),
          false,
          receiverLang,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
          return { ok: false, status: 400 };
        }
        throw error;
      }

      if (!sender?._id) {
        await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
        return { ok: false, status: 400 };
      }

      //check thier relation friend/pending request/no relation
      const usersRelationDoc = await this.friendReqRepo.checkUsersRelation(
        String(sender._id),
        String(receiver._id),
      );

      if (
        usersRelationDoc &&
        usersRelationDoc.status == FriendReqStatus.ACCEPTED
      ) {
        await this.emitSocketMessage(client, 400, 'common.AlreadyFriends');
        return { ok: false, status: 400 };
      } else if (
        usersRelationDoc &&
        usersRelationDoc.status === FriendReqStatus.PENDING
      ) {
        if (String(usersRelationDoc.senderId) === String(sender._id)) {
          await this.emitSocketMessage(
            client,
            400,
            'common.FriendRequestPending',
          );
          return { ok: false, status: 400 };
        } else {
          await this.emitSocketMessage(
            client,
            400,
            'common.FriendRequestAlreadyReceived',
          );
          return { ok: false, status: 400 };
        }
      }

      const receiverId = String(receiver._id);
      const senderId = String(sender._id);

      if (await this.isFriendListFull(senderId)) {
        await this.emitSocketMessage(client, 400, 'common.FriendLimitReached');
        return { ok: false, status: 400 };
      }

      if (await this.isFriendListFull(receiverId)) {
        await this.emitSocketMessage(
          client,
          400,
          'common.OtherFriendLimitReached',
        );
        return { ok: false, status: 400 };
      }

      const receiverDelivery =
        await this.socketService.inspectReceiverDeliveryState(server, receiverId);
      console.log(
        '[friend-req:send] receiver delivery snapshot',
        JSON.stringify({
          senderId,
          senderPlayerId: sender.playerId,
          receiverId,
          receiverPlayerId: received_playerId,
          receiverSocketStatus: receiverDelivery.deliveryStatus,
          room: receiverDelivery.room,
          socketsInRoom: receiverDelivery.socketsInRoom,
          socketIdsInRoom: receiverDelivery.socketIdsInRoom,
          redisPresence: receiverDelivery.redisPresence,
          presenceSocketConnected: receiverDelivery.presenceSocketConnected,
        }),
      );

      let friendRequest: Awaited<ReturnType<FriendReqRepository['create']>>;
      try {
        friendRequest = await this.friendReqRepo.create({
          senderId: String(client.data.user),
          receiverId,
        });
      } catch (error) {
        if (this.isMongoDuplicateKeyError(error)) {
          await this.emitSocketMessage(
            client,
            400,
            'common.FriendRequestPending',
          );
          return { ok: false, status: 400 };
        }
        throw error;
      }

      const requestId = String(friendRequest.id ?? (friendRequest as any)._id);
      console.log(
        '[friend-req:send] friend request created',
        JSON.stringify({
          requestId,
          senderId,
          senderPlayerId: sender.playerId,
          receiverId,
          receiverPlayerId: received_playerId,
          status: FriendReqStatus.PENDING,
        }),
      );

      const senderInventory = await this.findSenderInventoryEqp(senderId);

      await this.invalidateFriendReqCachesSafe(senderId, receiverId, requestId);

      // Deliver via the Socket.IO user room, not Redis presence.
      // Empty rooms are a no-op — request stays PENDING in Mongo and is
      // replayed on the receiver's next socket connect.
      const receiverRoom = this.socketService.getUserRoom(receiverId);
      const receivedEvent = this.buildFriendRequestReceivedPayload({
        requestId,
        senderPlayerId: String(sender.playerId),
        firstName: sender.firstName,
        lastName: sender.lastName,
        rankText: sender.rankText,
        rankId: sender.rank,
        level: sender.level,
        picture: sender.picture,
        eqpAvatarFrame: senderInventory.eqpAvatarFrame,
        eqpNameFrame: senderInventory.eqpNameFrame,
        eqpAvatar: senderInventory.eqpAvatar,
        lang: receiverLang,
      });

      console.log(
        '[friend-req:send] emitting friend:request:received to receiver room',
        JSON.stringify({
          requestId,
          receiverId,
          receiverPlayerId: received_playerId,
          receiverSocketStatus: receiverDelivery.deliveryStatus,
          room: receiverRoom,
          socketsInRoom: receiverDelivery.socketsInRoom,
          event: 'friend:request:received',
        }),
      );

      server.to(receiverRoom).emit('friend:request:received', receivedEvent);

      if (receiverDelivery.socketsInRoom > 0) {
        console.log(
          '[friend-req:send] live delivery expected (receiver in room)',
          JSON.stringify({
            requestId,
            receiverId,
            receiverSocketStatus: receiverDelivery.deliveryStatus,
            socketIdsInRoom: receiverDelivery.socketIdsInRoom,
          }),
        );
      } else {
        console.log(
          '[friend-req:send] live delivery skipped (receiver not in room) — will replay on reconnect',
          JSON.stringify({
            requestId,
            receiverId,
            receiverSocketStatus: receiverDelivery.deliveryStatus,
            redisPresence: receiverDelivery.redisPresence,
            presenceSocketConnected: receiverDelivery.presenceSocketConnected,
          }),
        );
      }

      await this.emitSocketMessage(client, 200, 'common.FriendRequestSent');
      console.log(
        '[friend-req:send] sender notified success',
        JSON.stringify({
          requestId,
          senderId,
          senderPlayerId: sender.playerId,
          receiverId,
          receiverPlayerId: received_playerId,
        }),
      );
      return { ok: true, status: 200 };
    } catch (error: any) {
      console.log(error);

      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
      return { ok: false, status: 500 };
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

  /** Reads equipped cosmetic ids from inventory, defaulting to zero when inventory is missing. */
  private async findSenderInventoryEqp(senderId: string): Promise<{
    eqpAvatarFrame: number;
    eqpNameFrame: number;
    eqpAvatar: number;
  }> {
    try {
      const inv = await this.playerInvService.findByUserIdMongoDoc(senderId);
      return {
        eqpAvatarFrame: inv?.eqpAvatarFrame ?? 0,
        eqpNameFrame: inv?.eqpNameFrame ?? 0,
        eqpAvatar: inv?.eqpAvatar ?? 0,
      };
    } catch (error) {
      if (error instanceof NotFoundException) {
        return { eqpAvatarFrame: 0, eqpNameFrame: 0, eqpAvatar: 0 };
      }
      throw error;
    }
  }

  /** Wrapper that logs cache invalidation failures without failing the socket flow. */
  private async invalidateFriendReqCachesSafe(
    senderId: string,
    receiverId: string,
    requestId?: string,
  ): Promise<void> {
    try {
      await this.invalidateFriendReqCaches(senderId, receiverId, requestId);
    } catch (error) {
      console.log('Failed to invalidate friend-req caches', error);
    }
  }

  /** Detects Mongo duplicate-key errors from concurrent duplicate friend requests. */
  private isMongoDuplicateKeyError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: number }).code === 11000
    );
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

  /** Socket handler: accepts a pending request, updates caches, and notifies the sender. */
  async friendReqAccepted(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const findReqest = await this.findById(payload.requestId);

      if (!findReqest || findReqest.data.status !== FriendReqStatus.PENDING) {
        await this.emitSocketMessage(
          client,
          400,
          'common.FriendRequestNotFound',
        );
        return;
      }

      if (String(findReqest.data.receiverId) !== String(client.data.user)) {
        await this.emitSocketMessage(
          client,
          403,
          'common.CannotRespondFriendRequest',
          { code: 'FRIEND_REQUEST_FORBIDDEN' },
        );
        return;
      }

      let sender: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        sender = await this.userService.findByIdFullDoc(
          String(findReqest.data.senderId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
          return;
        }
      }

      const senderLang = await this.gameSettingService.getUserLang(
        String(sender._id),
      );

      let receiver: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        receiver = await this.userService.findByIdFullDoc(
          String(findReqest.data.receiverId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidReceiverId');
          return;
        }
      }

      if (await this.isFriendListFull(String(findReqest.data.receiverId))) {
        await this.emitSocketMessage(client, 400, 'common.FriendLimitReached');
        return;
      }

      if (await this.isFriendListFull(String(findReqest.data.senderId))) {
        await this.emitSocketMessage(
          client,
          400,
          'common.OtherFriendLimitReached',
        );
        return;
      }

      const updated = await this.friendReqRepo.updateIfPending(
        String(payload.requestId),
        {
          status: FriendReqStatus.ACCEPTED,
        },
      );

      if (!updated) {
        await this.emitSocketMessage(
          client,
          400,
          'common.FriendRequestNotFound',
        );
        return;
      }

      await Promise.all([
        this.redisService.del(`friendReqData:${payload.requestId}`),
        this.redisService.del(
          `friendReqData:user:${String(findReqest.data.receiverId)}`,
        ),
        this.redisService.del(
          `friendReqData:user:${String(findReqest.data.senderId)}`,
        ),
        this.invalidateFriendIdsCache(String(findReqest.data.receiverId)),
        this.invalidateFriendIdsCache(String(findReqest.data.senderId)),
      ]);

      const receiverName =
        receiver.firstName +
        (receiver.lastName ? ' ' + receiver.lastName : '');
      server
        .to(this.socketService.getUserRoom(String(sender._id)))
        .emit('message', {
          status: 200,
          message: `${this.localService.translateByI18('common.YourFriendReqAccepted', senderLang)} ${receiverName}`,
        });

      // if friend is in recent player then remove him
      const [_, fetchRecentPlayer] = await Promise.all([
        this.socketService.emitFriendshipAccepted(
          String(sender._id),
          String(receiver._id),
        ),
        this.recentPlayerService.findByRecentPlayerId(
          String(sender._id),
          String(receiver._id),
        ),
      ]);

      if (fetchRecentPlayer) {
        await this.recentPlayerService.deleteById(
          String(fetchRecentPlayer._id),
        );
      }
    } catch (error: any) {
      console.log(error);

      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
    }
  }

  /** Socket handler: rejects a pending request by deleting it and notifying the sender. */
  async friendReqRejected(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const findReqest = await this.findById(payload.requestId);

      if (!findReqest || findReqest.data.status !== FriendReqStatus.PENDING) {
        await this.emitSocketMessage(
          client,
          400,
          'common.FriendRequestNotFound',
        );
        return;
      }

      if (String(findReqest.data.receiverId) !== String(client.data.user)) {
        await this.emitSocketMessage(
          client,
          403,
          'common.CannotRespondFriendRequest',
          { code: 'FRIEND_REQUEST_FORBIDDEN' },
        );
        return;
      }

      let sender: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        sender = await this.userService.findByIdFullDoc(
          String(findReqest.data.senderId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidSenderId');
          return;
        }
      }

      const senderLang = await this.gameSettingService.getUserLang(
        String(sender?._id),
      );

      let receiver: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        receiver = await this.userService.findByIdFullDoc(
          String(findReqest.data.receiverId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          await this.emitSocketMessage(client, 400, 'common.InvalidReceiverId');
          return;
        }
      }

      await this.deleteById(String(payload.requestId));

      const receiverName =
        receiver.firstName +
        (receiver.lastName ? ' ' + receiver?.lastName : '');
      server
        .to(this.socketService.getUserRoom(String(sender._id)))
        .emit('message', {
          status: 201,
          message: `${this.localService.translateByI18('common.YourFriendReqRejected', senderLang)} ${receiverName}`,
        });
    } catch (error: any) {
      console.log(error);

      await this.emitSocketMessage(client, 500, 'common.SomethingWentWrong');
    }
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
