import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { CreateUserDto } from './dto/create-user.dto';
import { UserStatus } from './schemas/user.schema';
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
import { GameSettingService } from '../game-setting/game-setting.service';
import { DefaultGameSetting } from '../game-setting/schemas/game-setting.schema';
import { FriendReqService } from '../friend-req/friend-req.service';

@Injectable()
export class UserService {
  constructor(
    private readonly userRepo: UserRepository,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => FriendReqService))
    private readonly friendReqService: FriendReqService,
  ) {}

  async findById(id: string, all: boolean = false, pass: boolean = false) {
    try {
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
        status: findUser.status,
        createdAt: findUser.createdAt,
      };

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
        status: findUser.status,
        createdAt: findUser.createdAt,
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
          last_name: usr.last_name,
          email: usr.email,
          email_verified: usr.email_verified,
          picture: usr.picture,
          avatar_id: usr.avatar_id,
          status: usr.status,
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

      createUserDto.status = UserStatus.ACTIVE;

      const createdUser = await this.userRepo.create(createUserDto);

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
      await this.findById(id, true);

      if (updateUserDto.password) {
        updateUserDto.password = await bcrypt.hash(updateUserDto.password, 10);
      }

      const updated = await this.userRepo.update(id, updateUserDto);

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating user!',
        );
      }

      return {
        message: 'User updated successfully',
        data: {
          id: updated.id,
          first_name: updated.first_name,
          last_name: updated.last_name,
          email: updated.email,
          email_verified: updated.email_verified,
          picture: updated.picture,
          avatar_id: updated.avatar_id,
          status: updated.status,
        },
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

      await this.updateById(findUser.data.id, { status: UserStatus.DELETED });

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
