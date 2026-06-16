import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSettingDocument,
  Language,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { GameModeDocType } from './types/gamemode.type';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `gameSettingData:${id}`,
      );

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
      await this.redisService.set(`gameSettingData:${id}`, data);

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
      const getDataFromRedis = await this.redisService.get(
        `gameSettingData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: GameModeDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findSetting = await this.gameSettingRepo.findByUserId(user_id);

      // console.log('GameSettingService-findByUserId', findSetting);

      if (!findSetting) {
        throw new NotFoundException('Game Setting do not found!');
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
      await this.redisService.set(`gameSettingData:user:${user_id}`, data);
      await this.redisService.set(`gameSettingData:${findSetting.id}`, data);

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
      // console.log('getUserLang-user_id: ', user_id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `gameSettingData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        console.log('From redis - Game setting findById');
        const data: GameModeDocType = JSON.parse(getDataFromRedis);

        return data.gameplay.language;
      }

      const findSetting = await this.findByUserId(user_id);

      // console.log('getUserLang-findSetting: ', findSetting);

      if (!findSetting) {
        return Language.ENGLISH;
      }

      const findLang = await this.gameSettingRepo.getUserLang(user_id);

      return findLang ?? Language.ENGLISH;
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
      await this.redisService.del(`gameSettfromgData:${findSetting.data.id}`);

      //remove data in redis
      await this.redisService.del(
        `gameSettingData:user:${findSetting.data.user_id}`,
      );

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
      await this.redisService.del(`gameSettfromgData:${findSetting.data.id}`);

      //remove data in redis
      await this.redisService.del(
        `gameSettingData:user:${findSetting.data.user_id}`,
      );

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
      const findSetting = await this.gameSettingRepo.findByUserId(user_id);

      if (!findSetting) {
        return;
      }

      await this.deleteById(findSetting.id);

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
