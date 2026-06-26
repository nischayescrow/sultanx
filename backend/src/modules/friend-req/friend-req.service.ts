import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { FriendReqRepository } from './repository/friend-req.repository';
import { UserService } from '../user/user.service';
import {
  FriendReq,
  FriendReqDocument,
  FriendReqStatus,
} from './schemas/friend-req.schema';
import {
  CreateFriendReqDto,
  UpdateFriendReqDto,
} from './dto/create-friend-req.dto';
import { Server, Socket } from 'socket.io';
import { RecentPlayerService } from '../recent-player/recent-player.service';
import { SocketService } from '../socket/socket.service';
import { UserLiveStatus } from '../user/schemas/user.schema';
import { FriendReqDocType, RecentPlayerFindDoc } from './types/friend-req.type';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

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

  async create(createFriendReqDto: CreateFriendReqDto) {
    try {
      const sender = await this.userService.findById(
        createFriendReqDto.senderId,
      );

      const receiver = await this.userService.findById(
        createFriendReqDto.receiverId,
      );

      if (!sender) {
        throw new NotFoundException('Sender do not found!');
      }

      if (!receiver) {
        throw new NotFoundException('Receiver do not found!');
      }

      await this.friendReqRepo.create({
        senderId: createFriendReqDto.senderId,
        receiverId: createFriendReqDto.receiverId,
      });

      return {
        message: 'Friend request created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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
        throw new BadRequestException('Request do not found!');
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

  async update(id: string, updateFriendReqDto: UpdateFriendReqDto) {
    try {
      const findReq = await this.findById(id);

      // console.log('findReq: ', findReq);

      if (!findReq || !findReq.data) {
        throw new NotFoundException('Request do not found!');
      }

      await this.friendReqRepo.update(id, updateFriendReqDto);

      //remove data from redis
      await this.redisService.del(`friendReqData:${id}`);
      await this.redisService.del(
        `friendReqData:user:${findReq.data.receiverId}`,
      );
      await this.redisService.del(
        `friendReqData:user:${findReq.data.senderId}`,
      );

      return {
        message: 'Friend request updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findReq = await this.findById(id);

      await this.friendReqRepo.delete(String(findReq.data._id));

      //remove data from redis
      await this.redisService.del(`friendReqData:${id}`);
      await this.redisService.del(
        `friendReqData:user:${String(findReq.data.receiverId)}`,
      );
      await this.redisService.del(
        `friendReqData:user:${String(findReq.data.senderId)}`,
      );

      return {
        message: 'Friend request deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findReq = await this.friendReqRepo.findByUserId(user_id, {
        _id: 1,
      });

      if (!findReq || findReq.length < 1) {
        return;
      }

      await Promise.all(
        findReq.map(async (frn) => {
          await this.friendReqRepo.delete(String(frn._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getAllFriend(user_id: string) {
    const friends = await this.friendReqRepo.getAllFriend(user_id);
    const userLang = await this.gameSettingService.getUserLang(user_id);

    const NoTitleRes = {
      20: await this.localService.translateByI18('common.NO_TITLE', userLang),
    };

    const NoBadgeRes = {
      20: await this.localService.translateByI18('common.NO_BADGE', userLang),
    };

    const data = await Promise.all(
      friends.map(async (frn) => {
        const findUser = await this.userService.findById(frn);

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }

        const userInventory = await this.playerInvService.findByUserId(
          findUser.data.id,
          userLang,
          {
            eqpAvatarFrame: 1,
            eqpNameFrame: 1,
            eqpTitle: 1,
            eqpBadges: 1,
          },
        );

        return {
          friend_id: findUser.data.id,
          first_name: findUser.data.first_name,
          last_name: findUser.data.last_name,
          equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
          equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
          equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
          equipped_badges: {
            1: userInventory.data.equipped_badges?.[1] ?? NoBadgeRes,
            2: userInventory.data.equipped_badges?.[2] ?? NoBadgeRes,
            3: userInventory.data.equipped_badges?.[3] ?? NoBadgeRes,
          },
          rank_text: findUser.data.rank_text,
          rank_id: findUser.data.rank_id,
          level: findUser.data.level,
          picture: findUser.data.picture,
          avatar_id: findUser.data.avatar_id,
          live_status: findUser.data.live_status,
        };
      }),
    );

    return { data };
  }

  async getAllFriendList(user_id: string) {
    const friends = await this.friendReqRepo.getAllFriend(user_id);

    return friends;
  }

  async getUserSentReqs(user_id: string) {
    const requests = await this.friendReqRepo.getUserSentReqs(user_id);

    const userLang = await this.gameSettingService.getUserLang(user_id);

    const NoTitleRes = {
      20: await this.localService.translateByI18('common.NO_TITLE', userLang),
    };

    const NoBadgeRes = {
      20: await this.localService.translateByI18('common.NO_BADGE', userLang),
    };

    const data = await Promise.all(
      requests.map(async (rq) => {
        const findUser = await this.userService.findById(String(rq.receiverId));

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }

        const userInventory = await this.playerInvService.findByUserId(
          findUser.data.id,
          userLang,
          {
            eqpAvatarFrame: 1,
            eqpNameFrame: 1,
            eqpTitle: 1,
            eqpBadges: 1,
          },
        );

        return {
          id: rq._id,
          receiver: {
            id: findUser.data.id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
            equipped_badges: {
              1: userInventory.data.equipped_badges?.[1] ?? NoBadgeRes,
              2: userInventory.data.equipped_badges?.[2] ?? NoBadgeRes,
              3: userInventory.data.equipped_badges?.[3] ?? NoBadgeRes,
            },
            rank_text: findUser.data.rank_text,
            rank_id: findUser.data.rank_id,
            level: findUser.data.level,
            avatar_id: findUser.data.avatar_id,
            picture: findUser.data.picture,
          },
          status: rq.status,
          createdAt: rq.createdAt,
          updatedAt: rq.updatedAt,
        };
      }),
    );

    return { data };
  }

  async getUserReceivedReqs(user_id: string) {
    const requests = await this.friendReqRepo.getUserReceivedReqs(user_id);

    const userLang = await this.gameSettingService.getUserLang(user_id);

    const NoTitleRes = {
      20: await this.localService.translateByI18('common.NO_TITLE', userLang),
    };

    const NoBadgeRes = {
      20: await this.localService.translateByI18('common.NO_BADGE', userLang),
    };
    const data = await Promise.all(
      requests.map(async (rq) => {
        const findUser = await this.userService.findById(String(rq.senderId));

        if (!findUser || !findUser.data) {
          throw new NotFoundException('User do not found!');
        }

        const userInventory = await this.playerInvService.findByUserId(
          findUser.data.id,
          userLang,
          {
            eqpAvatarFrame: 1,
            eqpNameFrame: 1,
            eqpTitle: 1,
            eqpBadges: 1,
          },
        );

        return {
          id: rq._id,
          sender: {
            id: findUser.data.id,
            first_name: findUser.data.first_name,
            last_name: findUser.data.last_name,
            equipped_avatarFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_nameFrame: userInventory.data.equipped_avatarFrame ?? 0,
            equipped_title: userInventory.data.equipped_title ?? NoTitleRes,
            equipped_badges: {
              1: userInventory.data.equipped_badges?.[1] ?? NoBadgeRes,
              2: userInventory.data.equipped_badges?.[2] ?? NoBadgeRes,
              3: userInventory.data.equipped_badges?.[3] ?? NoBadgeRes,
            },
            rank_text: findUser.data.rank_text,
            rank_id: findUser.data.rank_id,
            level: findUser.data.level,
            avatar_id: findUser.data.avatar_id,
            picture: findUser.data.picture,
          },
          status: rq.status,
          createdAt: rq.createdAt,
          updatedAt: rq.updatedAt,
        };
      }),
    );

    return { data };
  }

  async removeFriend(user_id: string, friend_id: string) {
    await this.friendReqRepo.removeFriend(user_id, friend_id);

    await this.socketService.emitUnfriend(friend_id);

    return {
      message: 'Friend removed successfully!',
    };
  }

  // Friend request Socket services
  async sentFriendReq(
    client: Socket,
    server: Server,
    payload: { sender_id: string; receiver_id: string },
  ) {
    try {
      if (payload.sender_id === payload.receiver_id) {
        client.emit('message', {
          status: 400,
          message: 'User can not send request himself!',
        });
        return;
      }

      const receiver = await this.userService.findById(
        payload.receiver_id,
        false,
      );

      // console.log('receiver!');

      if (!receiver || !receiver.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Receiver id!',
        });
        return;
      }

      const receiverLang = await this.gameSettingService.getUserLang(
        receiver.data.id,
      );

      const sender = await this.userService.findById(
        payload.sender_id,
        false,
        receiverLang,
      );

      if (!sender || !sender.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Sender id!',
        });
        return;
      }

      const senderInventory = await this.playerInvService.findByUserId(
        sender.data.id,
      );

      let isAlreadyFriend: boolean = false;

      const getSenderFriends = await this.friendReqRepo.getAllFriend(
        sender.data.id,
      );

      // console.log('getSenderFriends: ', getSenderFriends);

      if (getSenderFriends && getSenderFriends.length > 0) {
        const exist = getSenderFriends.some((frn) => frn === receiver.data?.id);
        if (exist) isAlreadyFriend = true;
      }

      // console.log('getSenderFriends!');

      if (isAlreadyFriend) {
        client.emit('message', {
          status: 400,
          message: `User already in friends list`,
        });
        return;
      }

      const getUserSentReqs = await this.friendReqRepo.getUserSentReqs(
        sender.data.id,
        { receiverId: 1, senderId: 1 },
      );

      const getUserReceivedReqs = await this.friendReqRepo.getUserReceivedReqs(
        sender.data.id,
        { receiverId: 1, senderId: 1 },
      );

      const userAllPendingReqs: MongoEntity<FriendReq>[] = [
        ...getUserSentReqs,
        ...getUserReceivedReqs,
      ];

      // console.log('getUserSentReqs: ', getUserSentReqs);

      // if there is already pending request
      if (userAllPendingReqs && userAllPendingReqs.length > 0) {
        const exist = userAllPendingReqs.filter(
          (r) =>
            (String(r.receiverId) === receiver.data?.id ||
              String(r.senderId) === receiver.data?.id) &&
            r.status === FriendReqStatus.PENDING,
        );

        // console.log('friend-req-exist: ', exist);

        if (exist && exist.length > 0) {
          client.emit('message', {
            status: 400,
            message: `Friend request still pending from user`,
          });
          return;
        }
      }

      const findReceiverSocket = await this.redisService.hget(
        `sessions:${payload.receiver_id}`,
        'socket_id',
      );

      // console.log('findReceiverSocket: ', findReceiverSocket);

      const friendRequest = await this.friendReqRepo.create({
        senderId: payload.sender_id,
        receiverId: payload.receiver_id,
      });

      // console.log('friendRequest: ', friendRequest);

      if (receiver.data.live_status !== UserLiveStatus.OFFLINE) {
        server.to(String(findReceiverSocket)).emit('friend:request:received', {
          request: {
            id: friendRequest.id,
            sender: {
              id: sender.data.id,
              first_name: sender.data.first_name,
              last_name: sender.data.last_name,
              equipped_avatarFrame:
                senderInventory.data.equipped_avatarFrame ?? 0,
              equipped_nameFrame:
                senderInventory.data.equipped_avatarFrame ?? 0,
              rank_text: sender.data.rank_text,
              rank_id: sender.data.rank_id,
              level: sender.data.level,
              avatar_id: sender.data.avatar_id,
              picture: sender.data.picture,
            },
          },
          message: `Friend request received from ${sender.data.first_name + ' ' + (sender.data.last_name ?? '')}.`,
        });

        await this.friendReqRepo.update(String(friendRequest.id), {
          status: FriendReqStatus.PENDING,
        });

        // console.log('friendRequest: ', friendRequest);
      } else {
        console.log('User is not live, pending req. added!!!');
      }

      // console.log('message(Friend request sent successfully) fired!!');
      client.emit('message', {
        status: 200,
        message: `Friend request sent successfully`,
      });

      // console.log('result: ', result);
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async friendReqAccepted(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const findReqest = await this.friendReqRepo.findById(payload.requestId);

      // console.log('findReqest: ', findReqest);

      if (!findReqest) {
        client.emit('message', {
          status: 400,
          server: `Friend Request do not found!`,
        });
        return;
      }

      const findSenderSocket = await this.redisService.hget(
        `sessions:${findReqest.senderId}`,
        'socket_id',
      );

      // console.log('findSenderSocket: ', findSenderSocket);

      const sender = await this.userService.findById(
        String(findReqest.senderId),
        false,
      );

      // console.log('sender: ', sender);

      if (!sender || !sender.data) {
        client.emit('message', { status: 400, message: 'Invalid Sender id!' });
        return;
      }

      const receiver = await this.userService.findById(
        String(findReqest.receiverId),
        false,
      );

      // console.log('receiver: ', receiver);

      if (!receiver || !receiver.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Receiver id!',
        });
        return;
      }

      // console.log('sender.data.live_status: ', sender.data.live_status);

      if (sender.data.live_status !== UserLiveStatus.OFFLINE) {
        // console.log('message(Friend request accepted by....) fired!!');
        server.to(String(findSenderSocket)).emit('message', {
          status: 200,
          message: `Friend request accepted by "${receiver.data.first_name + ' ' + (receiver.data.last_name ?? '')}"`,
        });
      }

      this.friendReqRepo.update(String(payload.requestId), {
        status: FriendReqStatus.ACCEPTED,
      });

      // if friend is in recent player then remove him
      const fetchRecentPlayer =
        await this.recentPlayerService.findByRecentPlayerId(
          sender.data.id,
          receiver.data.id,
        );

      // console.log('fetchRecentPlayer-remove him: ', fetchRecentPlayer);

      if (fetchRecentPlayer && fetchRecentPlayer.data) {
        await this.recentPlayerService.deleteById(fetchRecentPlayer.data.id);
      }
      // console.log('result: ', result);
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async friendReqRejected(
    client: Socket,
    server: Server,
    payload: { requestId: string },
  ) {
    try {
      const findReqest = await this.friendReqRepo.findById(payload.requestId);

      // console.log('findReqest: ', findReqest);

      if (!findReqest) {
        client.emit('message', {
          status: 400,
          message: `Friend Request do not found!`,
        });
        return;
      }

      const findSenderSocket = await this.redisService.hget(
        `sessions:${findReqest.senderId}`,
        'socket_id',
      );

      // console.log('findSenderSocket: ', findSenderSocket);

      const sender = await this.userService.findById(
        String(findReqest.senderId),
        false,
      );

      // console.log('sender: ', sender);

      if (!sender || !sender.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Sender id!',
        });
        return;
      }

      const receiver = await this.userService.findById(
        String(findReqest.receiverId),
        false,
      );

      // console.log('receiver: ', receiver);

      if (!receiver || !receiver.data) {
        client.emit('message', {
          status: 400,
          message: 'Invalid Receiver id!',
        });
        return;
      }

      // console.log('sender.data.live_status: ', sender.data.live_status);

      if (sender.data.live_status !== UserLiveStatus.OFFLINE) {
        console.log('message(Friend request rejected by....) fired!!');
        server.to(String(findSenderSocket)).emit('message', {
          status: 201,
          message: `Friend request rejected by "${receiver.data.first_name + ' ' + (receiver.data.last_name ?? '')}"`,
        });
      }

      this.friendReqRepo.update(String(payload.requestId), {
        status: FriendReqStatus.REJECTED,
      });
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }

  async getFriendListReq(client: Socket) {
    try {
      const findUser = await this.userService.findById(client.data.user, false);

      if (!findUser || !findUser.data) {
        client.emit('message', { status: 400, message: 'Invalid Sender id!' });
        return;
      }

      const getFriends = await this.getAllFriend(findUser.data.id);

      // console.log('getFriends: ', getFriends);

      console.log('friend:list:update fired!!');
      client.emit('friend:list:update', {
        friendListUpdated: true,
        data: getFriends.data,
      });
    } catch (error: any) {
      console.log(error);

      client.emit('message', {
        status: 500,
        message: error.message,
      });
    }
  }
}
