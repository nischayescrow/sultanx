import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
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
import { UserLiveStatus } from '../user/schemas/user.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { FindByIdFullUserType } from '../user/types/user.type';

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

    const data = await Promise.all(
      friends.map(
        async (frn) =>
          await this.userService.getUserWithEqpInventory(frn, userLang),
      ),
    );

    return { data };
  }

  async getAllFriendIds(user_id: string): Promise<string[]> {
    const friends = await this.friendReqRepo.getAllFriend(user_id);

    return friends;
  }

  async getUserSentReqs(user_id: string) {
    const requests = await this.friendReqRepo.getUserSentReqs(user_id);

    const userLang = await this.gameSettingService.getUserLang(user_id);

    const data = await Promise.all(
      requests.map(async (rq) => {
        const getReceiver = await this.userService.getUserWithEqpInventory(
          String(rq.receiverId),
          userLang,
        );

        return {
          id: rq._id,
          receiver: getReceiver,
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

    const data = await Promise.all(
      requests.map(async (rq) => {
        const getSender = await this.userService.getUserWithEqpInventory(
          String(rq.senderId),
          userLang,
        );

        return {
          id: rq._id,
          sender: getSender,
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
      if (payload.sender_id !== client.data.user) {
        client.emit('message', {
          status: 400,
          message: 'User himself only send request!',
        });
        return;
      }
      if (payload.sender_id === payload.receiver_id) {
        client.emit('message', {
          status: 400,
          message: 'User can not send request himself!',
        });
        return;
      }

      let receiver: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        receiver = await this.userService.findByIdFullDoc(
          payload.receiver_id,
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Receiver id!',
          });
          return;
        }
      }

      const receiverLang = await this.gameSettingService.getUserLang(
        String(receiver._id),
      );

      let sender: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        sender = await this.userService.findByIdFullDoc(
          payload.sender_id,
          false,
          receiverLang,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Sender id!',
          });
          return;
        }
      }

      const senderInventory = await this.playerInvService.findByUserIdFullDoc(
        String(sender._id),
      );

      let isAlreadyFriend: boolean = false;

      const getSenderFriends = await this.friendReqRepo.getAllFriend(
        String(sender._id),
      );

      // console.log('getSenderFriends: ', getSenderFriends);

      if (getSenderFriends && getSenderFriends.length > 0) {
        const exist = getSenderFriends.some(
          (frn) => frn === String(receiver._id),
        );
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
        String(sender._id),
        { receiverId: 1, senderId: 1, status: 1 },
      );

      const getUserReceivedReqs = await this.friendReqRepo.getUserReceivedReqs(
        String(sender._id),
        { receiverId: 1, senderId: 1, status: 1 },
      );

      const userAllPendingReqs: MongoEntity<FriendReq>[] = [
        ...getUserSentReqs,
        ...getUserReceivedReqs,
      ];

      // console.log('userAllPendingReqs: ', userAllPendingReqs);

      // if there is already pending request
      if (userAllPendingReqs && userAllPendingReqs.length > 0) {
        const exist = userAllPendingReqs.filter(
          (r) =>
            (String(r.receiverId) === String(sender._id) ||
              String(r.senderId) === String(sender._id)) &&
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

      if (receiver.liveStatus !== UserLiveStatus.OFFLINE) {
        server.to(String(findReceiverSocket)).emit('friend:request:received', {
          request: {
            id: friendRequest.id,
            sender: {
              id: String(sender._id),
              first_name: sender.firstName,
              last_name: sender.lastName,
              equipped_avatarFrame: senderInventory.eqpAvatarFrame ?? 0,
              equipped_nameFrame: senderInventory.eqpNameFrame ?? 0,
              rank_text: sender.rankText,
              rank_id: sender.rank,
              level: sender.level,
              avatar_id: sender.avatarId,
              picture: sender.picture,
            },
          },
          message: `You have received a friend request from ${sender.firstName + (sender.lastName ? ' ' + sender.lastName : '')}.`,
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

      let sender: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        sender = await this.userService.findByIdFullDoc(
          String(findReqest.senderId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Sender id!',
          });
          return;
        }
      }

      const senderLang = await this.gameSettingService.getUserLang(
        String(sender._id),
      );

      let receiver: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        receiver = await this.userService.findByIdFullDoc(
          String(findReqest.receiverId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Receiver id!',
          });
          return;
        }
      }

      if (sender.liveStatus !== UserLiveStatus.OFFLINE) {
        server.to(String(findSenderSocket)).emit('message', {
          status: 200,
          message: `${this.localService.translateByI18('common.YourFriendReqAccepted', senderLang)} ${receiver.firstName + (receiver.lastName ? ' ' + receiver.lastName : '')}`,
        });
      }

      this.friendReqRepo.update(String(payload.requestId), {
        status: FriendReqStatus.ACCEPTED,
      });

      // if friend is in recent player then remove him
      const fetchRecentPlayer =
        await this.recentPlayerService.findByRecentPlayerId(
          String(sender._id),
          String(receiver._id),
        );

      // console.log('fetchRecentPlayer-remove him: ', fetchRecentPlayer);

      if (fetchRecentPlayer) {
        await this.recentPlayerService.deleteById(
          String(fetchRecentPlayer._id),
        );
      }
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

      let sender: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        sender = await this.userService.findByIdFullDoc(
          String(findReqest.senderId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Sender id!',
          });
          return;
        }
      }

      const senderLang = await this.gameSettingService.getUserLang(
        String(sender?._id),
      );

      let receiver: FindByIdFullUserType = {} as FindByIdFullUserType;

      try {
        receiver = await this.userService.findByIdFullDoc(
          String(findReqest.receiverId),
          false,
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          client.emit('message', {
            status: 400,
            message: 'Invalid Receiver id!',
          });
          return;
        }
      }

      // console.log('sender.data.live_status: ', sender.data.live_status);

      if (sender.liveStatus !== UserLiveStatus.OFFLINE) {
        // console.log('message(Friend request rejected by....) fired!!');
        server.to(String(findSenderSocket)).emit('message', {
          status: 201,
          message: `${this.localService.translateByI18('common.YourFriendReqAccepted', senderLang)} ${receiver.firstName + (receiver.lastName ? ' ' + receiver?.lastName : '')}`,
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
      const getFriends = await this.getAllFriend(client.data.user);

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
