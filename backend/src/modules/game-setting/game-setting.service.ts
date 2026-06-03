import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { isObjectIdOrHexString, Types } from 'mongoose';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSettingDocument,
  Language,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { toDotNotation } from '@/utils/helperFunctions';
import { GameModeDocType } from './types/gamemode.type';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`gameSettingData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findSetting = await this.gameSettingRepo.findById(id);

      // console.log('findById', findSetting);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
      }

      const data: Partial<GameSettingDocument> & { id: string } = {
        id: findSetting.id,
        user_id: findSetting.user_id,
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `gameSettingData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string): Promise<{ data: GameModeDocType }> {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `gameSettingData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: GameModeDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findUser = await this.userService.findById(user_id, true);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findSetting = await this.gameSettingRepo.findByUserId(user_id);

      // console.log('findByUserId', findSetting);

      if (!findSetting) {
        // throw new NotFoundException('Game Setting do not found!');
        await this.gameSettingRepo.create(String(user_id), DefaultGameSetting);

        return await this.findByUserId(user_id);
      }

      const data: GameModeDocType = {
        id: findSetting.id,
        user_id: findSetting.user_id,
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `gameSettingData:user:${user_id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      //Store data in redis for 4 hr
      await this.redis.set(
        `gameSettingData:${findSetting.id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserLang(user_id: string): Promise<Language> {
    try {
      const isObjectId = isObjectIdOrHexString(user_id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user_id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `gameSettingData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: GameModeDocType = JSON.parse(getDataFromRedis);

        return data.gameplay.language;
      } else {
        await this.findByUserId(user_id);
      }

      const findUser = await this.userService.findById(user_id, true);

      // console.log('findByUserId-findUser: ', findUser);

      if (!findUser || !findUser.data) {
        throw new NotFoundException('User do not found!');
      }

      const findLang = await this.gameSettingRepo.getUserLang(user_id);

      return findLang;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(id: string, createGameSettingDto: CreateGameSettingDto) {
    try {
      const findSetting = await this.gameSettingRepo.findByUserId(id);

      if (findSetting) {
        throw new NotFoundException('Game Setting already exist!');
      }

      await this.gameSettingRepo.create(id, createGameSettingDto);

      return {
        message: 'Game Setting created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateGameSettingDto: UpdateGameSettingDto) {
    try {
      // console.log('updateGameSettingDto: ', updateGameSettingDto);

      const findSetting = await this.findById(id);

      if (!findSetting || !findSetting.data) {
        throw new NotFoundException('Game Setting do not found!');
      }

      const updated = await this.gameSettingRepo.update(
        id,
        updateGameSettingDto,
      );

      // console.log('updatedSettings: ', updated);

      //remove data from redis
      await this.redis.del(`gameSettfromgData:${findSetting.data.id}`);

      //remove data in redis
      await this.redis.del(`gameSettingData:user:${findSetting.data.user_id}`);

      return {
        status: true,
        message: 'Game Setting updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findSetting = await this.findById(id);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
      }

      // console.log('UpdateId: ', id);

      await this.gameSettingRepo.delete(id);

      //remove data from redis
      await this.redis.del(`gameSettfromgData:${findSetting.data.id}`);

      //remove data in redis
      await this.redis.del(`gameSettingData:user:${findSetting.data.user_id}`);

      return {
        message: 'Game Setting deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const findSetting = await this.findByUserId(user_id);

      await this.deleteById(findSetting.data.id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedSettings() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.create(usr.id, DefaultGameSetting);
      }),
    );

    return { ok: true };
  }
}
