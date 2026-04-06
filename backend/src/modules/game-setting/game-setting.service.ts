import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { Types } from 'mongoose';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSettingDocument,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { toDotNotation } from 'src/utils/helperFunctions';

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

  async findByUserId(user_id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `gameSettingData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findUser = await this.userService.findById(user_id);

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
      console.log('updateGameSettingDto: ', updateGameSettingDto);

      const findSetting = await this.findById(id);

      if (!findSetting || !findSetting.data) {
        throw new NotFoundException('Game Setting do not found!');
      }

      // const removeUndefinedDeep = (obj: any) => {
      //   if (Array.isArray(obj)) {
      //     return obj
      //       .map((v) => removeUndefinedDeep(v))
      //       .filter((v) => v !== undefined);
      //   } else if (typeof obj === 'object' && obj !== null) {
      //     return Object.entries(obj)
      //       .filter(([_, v]) => v !== undefined)
      //       .reduce((acc, [k, v]) => {
      //         acc[k] = removeUndefinedDeep(v);
      //         return acc;
      //       }, {});
      //   }
      //   return obj;
      // };

      // const cleanedObjectImmutable = removeUndefinedDeep(updateGameSettingDto);

      // console.log('cleanedObjectImmutable: ', cleanedObjectImmutable);

      // if (cleanedObjectImmutable.gameplay && findSetting.data.gameplay) {
      //   Object.assign(
      //     findSetting.data.gameplay,
      //     cleanedObjectImmutable.gameplay,
      //   );
      // }

      // if (cleanedObjectImmutable.controls && findSetting.data.controls) {
      //   if (cleanedObjectImmutable.controls.drift_tunning) {
      //     Object.assign(
      //       findSetting.data.controls.drift_tunning,
      //       cleanedObjectImmutable.controls.drift_tunning,
      //     );

      //     delete cleanedObjectImmutable.controls.drift_tunning;
      //   }

      //   // console.log('cleanedObjectImmutable:', cleanedObjectImmutable);

      //   Object.assign(
      //     findSetting.data.controls,
      //     cleanedObjectImmutable.controls,
      //   );
      // }

      // if (cleanedObjectImmutable.graphics && findSetting.data.graphics) {
      //   Object.assign(
      //     findSetting.data.graphics,
      //     cleanedObjectImmutable.graphics,
      //   );
      // }

      // if (cleanedObjectImmutable.sound && findSetting.data.sound) {
      //   Object.assign(findSetting.data.sound, cleanedObjectImmutable.sound);
      // }

      // const updated = await this.gameSettingRepo.update(id, {
      //   gameplay: findSetting.data.gameplay,
      //   controls: findSetting.data.controls,
      //   graphics: findSetting.data.graphics,
      //   sound: findSetting.data.sound,
      // });

      const updated = await this.gameSettingRepo.update(
        id,
        updateGameSettingDto,
      );

      console.log('updatedSettings: ', updated);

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
}
