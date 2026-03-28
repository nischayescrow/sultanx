import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UserAccStatus } from './schemas/user.schema';
import { UpdateUserDto } from './dto/update-user.dto';
import * as bcrypt from 'bcrypt';
import {
  findByIdResType,
  FriendReqType,
  FrinedsListType,
  UserOnlineStatus,
  UserProj,
} from './types/user.type';
import { UserRepository } from './repositories/user.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { SessionHash } from '../auth/types/auth.type';
import { isObjectIdOrHexString } from 'mongoose';
// import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    // @Inject(forwardRef(() => GameSettingService))
    // private readonly gameSettingService: GameSettingService,
  ) {}

  async findById(id: string, all: boolean = false, pass: boolean = false) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      //Get user from redis if exist
      const getUserFromRedis = await this.redis.get(`userData:${id}`);

      if (getUserFromRedis) {
        console.log('From redis');
        const data = JSON.parse(getUserFromRedis);

        return {
          data,
        };
      }

      const findUser = await this.userRepo.findById(id, all);

      console.log('findUser-findById', findUser);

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
        acc_status: findUser.acc_status,
        live_status: findUser.live_status,
      };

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
    pass: boolean = false,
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

      await this.userRepo.create(createUserDto);

      // create user default Game settings
      // await this.gameSettingService.create(createdUser.id, DefaultGameSetting);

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
      const findUser = await this.findById(id, true);

      // remove userData from redis
      await this.redis.del(`userData:${findUser.data.id}`);

      if (updateUserDto.password) {
        updateUserDto.password = await bcrypt.hash(updateUserDto.password, 10);
      }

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
        live_status: updated.live_status,
      };

      //Update & Store user data in redis for 4 hr
      await this.redis.set(
        `userData:${updated.id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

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

  // User online status
  async getUserOnlineStatus(id: string): Promise<UserOnlineStatus | null> {
    try {
      const findUser = await this.userRepo.findById(id, false);

      // console.log('findUser-findById', findUser);

      if (!findUser) {
        return null;
      }

      const userSession = (await this.redis.hgetall(
        `sessions:${id}`,
      )) as unknown as SessionHash;

      if (!userSession || !userSession.session_id) {
        return UserOnlineStatus.OFFLINE;
      }

      const userSocket = await this.redis.get(
        `sockets:${userSession.socket_id}`,
      );

      if (!userSocket) {
        return UserOnlineStatus.OFFLINE;
      }

      const userOnlineStatus = await this.redis.get(`online:${id}`);

      if (!userOnlineStatus) {
        return UserOnlineStatus.OFFLINE;
      }

      return UserOnlineStatus.ONLINE;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
