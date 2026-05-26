import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto, UpdateUserDto } from './dto/create-user.dto';
import { UserAccStatus } from './schemas/user.schema';
import * as bcrypt from 'bcrypt';
import { SearchUserDocType, UserDocType } from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import Redis from 'ioredis';
import { isObjectIdOrHexString } from 'mongoose';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { DefaultGameSetting } from '../game-setting/schemas/game-setting.schema';
import { RewardProgressService } from '../daily-reward/reward-progress.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => LeaderboardService))
    private readonly leaderBoardService: LeaderboardService,
    @Inject(forwardRef(() => RewardProgressService))
    private readonly rewardProgressService: RewardProgressService,
  ) {}

  async findById(id: string): Promise<{ data: UserDocType | null }> {
    try {
      // console.log('findUser-findById-Id:', id);
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`userData:${id}`);

      if (getDataFromRedis) {
        const data: UserDocType = JSON.parse(getDataFromRedis);
        console.log('From redis: ', data);

        return { data };
      }

      const findUser = await this.userRepo.findById(id);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        return { data: null };
      }

      let data: UserDocType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        auth_type: findUser.auth_type,
        auth_id: findUser.auth_id,
        auth_id_verified: findUser.auth_id_verified,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank: findUser.rank,
        level: findUser.level,
        tutorial_progress: findUser.tutorial_progress,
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

  async findByAuthId(auth_id: string, pass: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `userData:auth_id:${auth_id}`,
      );

      if (getDataFromRedis) {
        const data: UserDocType = JSON.parse(getDataFromRedis);
        console.log('From redis: ', data);

        return { data };
      }

      const findUser = await this.userRepo.findByAuthId(auth_id);

      if (!findUser) {
        return { data: null };
      }

      // console.log('findUser', findUser);

      let data: UserDocType = {
        id: findUser.id,
        first_name: findUser.first_name,
        last_name: findUser.last_name,
        auth_id: findUser.auth_id,
        auth_id_verified: findUser.auth_id_verified,
        picture: findUser.picture,
        avatar_id: findUser.avatar_id,
        totalCoins: findUser.totalCoins,
        totalTickets: findUser.totalTickets,
        totalXp: findUser.totalXp,
        totalDriftScore: findUser.totalDriftScore,
        rank: findUser.rank,
        level: findUser.level,
        tutorial_progress: findUser.tutorial_progress,
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

      //Store user data in redis for 4 hr
      await this.redis.set(
        `userData:auth_id:${findUser.id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      //Store data in redis for 4 hr
      await this.redis.set(
        `userData:${findUser.id}`,
        JSON.stringify({
          ...data,
          auth_type: findUser.auth_type,
        }),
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

  async search(text: string, limit: number = 10, page: number = 1) {
    try {
      const findUsers = await this.userRepo.search(text, limit, page);

      // console.log(findUsers);

      if (!findUsers.users || findUsers.users.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: SearchUserDocType[] = findUsers.users.map((usr) => {
        return {
          id: usr.id,
          first_name: usr.first_name,
          last_name: usr.last_name,
          auth_type: usr.auth_type,
          auth_id: usr.auth_id,
          auth_id_verified: usr.auth_id_verified,
          picture: usr.picture,
          avatar_id: usr.avatar_id,
          totalCoins: usr.totalCoins,
          totalTickets: usr.totalTickets,
          totalXp: usr.totalXp,
          totalDriftScore: usr.totalDriftScore,
          rank: usr.rank,
          level: usr.level,
          acc_status: usr.acc_status,
          live_status: usr.live_status,
          createdAt: usr.createdAt,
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
      const findUser = await this.findByAuthId(createUserDto.auth_id, true);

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

      // create user default daily-reward-progress
      await this.rewardProgressService.create({ user_id: created.id });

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
      await this.findById(id);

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

      const data: UserDocType = {
        id: updated.id,
        first_name: updated.first_name,
        last_name: updated.last_name,
        auth_id: updated.auth_id,
        auth_id_verified: updated.auth_id_verified,
        picture: updated.picture,
        avatar_id: updated.avatar_id,
        totalCoins: updated.totalCoins,
        totalTickets: updated.totalTickets,
        totalXp: updated.totalXp,
        totalDriftScore: updated.totalDriftScore,
        rank: updated.rank,
        level: updated.level,
        tutorial_progress: updated.tutorial_progress,
        acc_status: updated.acc_status,
        live_status: updated.live_status,
      };

      //remove data from redis
      await this.redis.del(`userData:${updated.id}`);
      await this.redis.del(`userData:auth_id:${updated.auth_id}`);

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
      const findUser = await this.findById(id);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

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

  async getUserLiveStatus(user_id: string) {
    const user = await this.findById(user_id);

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
