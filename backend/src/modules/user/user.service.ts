import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import { UserAccStatus, UserLiveStatus } from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { findByIdResType } from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { isObjectIdOrHexString } from 'mongoose';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { DefaultGameSetting } from '../game-setting/schemas/game-setting.schema';
import { Server } from 'socket.io';
import { FriendReqService } from '../friend-req/friend-req.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderBoardService: LeaderboardService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
  ): Promise<{ data: findByIdResType | null }> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`userData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: findByIdResType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findUser = await this.userRepo.findById(id, all);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        return { data: null };
      }

      let data: findByIdResType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        email: findUser.email,
        email_verified: findUser.email_verified,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `userData:${findUser.id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(): Promise<{ data: findByIdResType[] | null }> {
    try {
      const data = await this.userRepo.findAll();

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByEmail(
    email: string,
    all: boolean = false,
    pass: boolean = false,
  ) {
    try {
      const findUser = await this.userRepo.findByEmail(email, all);

      if (!findUser) {
        return { data: null };
      }

      // console.log('findUser', findUser);

      let data: findByIdResType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        email: findUser.email,
        email_verified: findUser.email_verified,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

      //Store user data in redis for 4 hr
      await this.redis.set(
        `userData:${findUser.id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      if (pass) data.password = findUser.password;

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(
    user_id: string,
    text: string,
    limit: number = 10,
    page: number = 1,
    all: boolean = false,
  ) {
    try {
      const findUsers = await this.userRepo.search(
        user_id,
        text,
        limit,
        page,
        all,
      );

      // console.log(findUsers);

      if (!findUsers.users || findUsers.users.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data = findUsers.users.map((usr) => {
        return {
          id: usr.id,
          first_name: usr.first_name,
          picture: usr.picture,
          avatar_id: usr.avatar_id,
          live_status: usr.live_status,
        };
      });

      return {
        data,
        total: findUsers.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createUserDto: CreateUserDto) {
    try {
      const findUser = await this.findByEmail(createUserDto.email, true);

      if (findUser.data) {
        throw new BadRequestException('User already registered!');
      }

      if (createUserDto.password) {
        createUserDto.password = await bcrypt.hash(createUserDto.password, 10);
      }

      createUserDto.acc_status = UserAccStatus.ACTIVE;

      const created = await this.userRepo.create(createUserDto);

      // console.log('Created-USer: ', created);

      // create user default Game settings
      await this.gameSettingService.create(created.id, DefaultGameSetting);

      // create user default leaderboards
      await this.leaderBoardService.createUserLeaderBoards(created.id);

      return {
        message: 'User created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateUserDto: UpdateUserDto) {
    try {
      await this.findById(id, true);

      if (updateUserDto.password) {
        updateUserDto.password = await bcrypt.hash(updateUserDto.password, 10);
      }

      // console.log('updateUserDto: ', updateUserDto);

      const updated = await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      const data: findByIdResType = {
        id: updated.id,
        first_name: updated.first_name,
        last_name: updated.last_name,
        email: updated.email,
        email_verified: updated.email_verified,
        picture: updated.picture,
        avatar_id: updated.avatar_id,
        totalCoins: updated.totalCoins,
        totalXp: updated.totalXp,
        totalDriftScore: updated.totalDriftScore,
        live_status: updated.live_status,
      };

      //remove data from redis
      await this.redis.del(`userData:${updated.id}`);

      return {
        message: 'User updated successfully',
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);
      const findUser = await this.findById(id, true);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      //remove data from redis
      await this.redis.del(`userData:${findUser.data.id}`);

      await this.updateById(findUser.data.id, {
        acc_status: UserAccStatus.DELETED,
      });

      return {
        message: 'User deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async broadcastUserStatus(
    server: Server,
    user_id: string,
    user_first_name: string,
  ) {
    const getAllFriends = await this.friendReqService.getAllFriend(user_id);

    // console.log('getAllFriends: ', getAllFriends);

    if (getAllFriends.data && getAllFriends.data.length > 0) {
      await Promise.all(
        getAllFriends.data.map(async (frn) => {
          if (frn.live_status === UserLiveStatus.ONLINE) {
            const socket = await this.redis.hget(
              `sessions:${frn.friend_id}`,
              'socket_id',
            );

            // console.log('Friend-Socket: ', socket);

            if (socket) {
              server
                .to(socket)
                .emit('message', { message: `${user_first_name} is Online.` });
            } else {
              console.log('Frined is not live!');
            }
          }
        }),
      );
    }
  }

  async getUserLiveStatus(user_id: string) {
    const user = await this.findById(user_id, true);

    if (!user || !user.data) {
      throw new NotFoundException('User do not found!');
    }

    const socket = await this.redis.hget(
      `sessions:${user.data.id}`,
      'socket_id',
    );

    return {
      socket_id: socket,
      live_status: user.data.live_status,
    };
  }

  async getUserFcmToken(id: string): Promise<string | null> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      const findUser = await this.userRepo.findById(id);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        throw new NotFoundException('User do not found!');
      }
      return findUser.fcmToken;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
