import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { GameSettingRepository } from './repositories/game-setting.repository';
import { CreateGameSettingDto } from './dto/create-game-setting.dto';
import { UpdateGameSettingDto } from './dto/update-game-setting.dto';
import {
  DefaultGameSetting,
  GameSetting,
  Language,
} from './schemas/game-setting.schema';
import { UserService } from '../user/user.service';
import { GameSettDocType } from './types/gameSetting.type';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';

@Injectable()
export class GameSettingService {
  constructor(
    private readonly gameSettingRepo: GameSettingRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameSetting> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameSettingData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<GameSetting> = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findSetting = await this.gameSettingRepo.findById(id, projection);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`gameSettingData:${id}`, findSetting);
      }

      return {
        data: findSetting,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<GameSettDocType> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `gameSettingData:user:${user_id}`,
        );

        if (getDataFromRedis) {
          const cached = JSON.parse(getDataFromRedis);

          return {
            data: {
              id: String(cached._id),
              user_id: cached.userId,
              gameplay: cached.gameplay,
              controls: cached.controls,
              graphics: cached.graphics,
              sound: cached.sound,
            },
          };
        }
      }

      const findSetting = await this.gameSettingRepo.findByUserId(
        user_id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `gameSettingData:user:${user_id}`,
          findSetting,
        );
        await this.redisService.set(
          `gameSettingData:${findSetting._id}`,
          findSetting,
        );
      }

      let data: Partial<GameSettDocType> = {
        id: String(findSetting._id),
        user_id: findSetting.userId,
        gameplay: findSetting.gameplay,
        controls: findSetting.controls,
        graphics: findSetting.graphics,
        sound: findSetting.sound,
      };

      data = removeUndefined<Partial<GameSettDocType>>(data);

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
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `userLang:user:${user_id}`,
      );

      if (getDataFromRedis) {
        const data: Language = JSON.parse(getDataFromRedis);

        return data;
      }

      const findLang = await this.gameSettingRepo.getUserLang(user_id);

      await this.redisService.set(`userLang:user:${user_id}`, findLang);

      return findLang ?? Language.ENGLISH;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(id: string, createGameSettingDto: CreateGameSettingDto) {
    try {
      try {
        const findSetting = await this.gameSettingRepo.findByUserId(id);

        if (findSetting) {
          throw new BadRequestException(
            'User already have Game settings document!',
          );
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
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
      const updated = await this.gameSettingRepo.update(
        id,
        updateGameSettingDto,
      );

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occurs while updating game settings!',
        );
      }

      //remove data from redis
      await this.redisService.del(`gameSettingData:${updated._id}`);
      await this.redisService.del(`gameSettingData:user:${updated.userId}`);
      await this.redisService.del(`userLang:user:${updated.userId}`);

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
      const deleted = await this.gameSettingRepo.delete(id);

      if (!deleted) {
        throw new InternalServerErrorException(
          'Error occurs while deleting game settings!',
        );
      }

      //remove data from redis
      await this.redisService.del(`gameSettingData:${deleted._id}`);
      await this.redisService.del(`gameSettingData:user:${deleted.userId}`);
      await this.redisService.del(`userLang:user:${deleted.userId}`);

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
      const findSetting = await this.gameSettingRepo.findByUserId(user_id, {
        _id: 1,
      });

      if (!findSetting) {
        return { status: true };
      }

      await this.deleteById(String(findSetting._id));

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seedSettings() {
    try {
      const findUsers = await this.userService.findAll({ _id: 1 });

      if (!findUsers) {
        return { ok: true };
      }

      await Promise.all(
        findUsers.map(async (usr) => {
          try {
            await this.create(String(usr._id), DefaultGameSetting);
          } catch (error) {
            if (
              !(
                error instanceof BadRequestException ||
                error instanceof NotFoundException
              )
            ) {
              throw error;
            }
          }
        }),
      );

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
