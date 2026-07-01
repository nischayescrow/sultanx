import {
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import {
  AllPlayerLevelDoc,
  PlayerLevelDocType,
} from './types/playerLevel.type';
import { UserService } from '../user/user.service';
import { RedisService } from '../redis/redis.service';
import {
  LocalizationService,
  localizeFields,
} from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataService } from '../gameData/gameData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { PlayerLevel } from './schemas/playerLevel.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly gameDataService: GameDataService,
    private readonly gameSettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerLevelData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<PlayerLevel> = JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayerLevel = await this.playerLevelRepo.findById(
        id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`playerLevelData:${id}`, findPlayerLevel);
      }

      return findPlayerLevel;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //Give player level info. from mongodb
  async findByLevelNo(
    level: number,
    lang: Language,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerLevelDocType>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerLevelData:level:${level}:lang:${lang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: Partial<PlayerLevelDocType> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findPlayerLevel = await this.playerLevelRepo.findByLevelNo(
        level,
        projection,
      );

      const data: Partial<PlayerLevelDocType> = localizeFields(
        findPlayerLevel,
        ['displayName'],
        lang,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerLevelData:level:${level}:lang:${lang}`,
          data,
        );
      }

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //All player level information calculated from formula or redis
  async findAllFromRedis(user_id?: string) {
    try {
      const userLang = user_id
        ? await this.gameSettService.getUserLang(user_id)
        : Language.ENGLISH;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerLevelData:all:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AllPlayerLevelDoc[] = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayerLevels = await this.playerLevelRepo.findAll({
        level: 1,
        displayName: 1,
        rewardId: 1,
      });
      const BASE_XP = parseFloat(process.env.LEVEL_BASE_XP!);
      let NEXT_TARGET = 0;
      const MULTIPLIER = parseFloat(process.env.LEVEL_MUTIPLIER!);

      let data: AllPlayerLevelDoc[] = [];

      if (findPlayerLevels && findPlayerLevels.length > 0) {
        for (let lvl of findPlayerLevels) {
          const findData = await this.gameDataService.getGameAndAssetData(
            String(lvl.rewardId),
            userLang,
          );

          NEXT_TARGET += Math.round(
            BASE_XP * Math.pow(MULTIPLIER, lvl.level - 1),
          );

          // console.log('Level: ', lvl.level, ' : ', NEXT_TARGET);

          data.push({
            levelName: this.localService.translate(
              lvl.displayName,
              userLang,
            ) as string,
            requiredXp: NEXT_TARGET,
            reward_type: findData.assetData.assetType,
            reward_name: findData.assetData.assetName,
            reward_image_no: findData.assetData.assetId,
            quantity: findData.gameData.quantity,
          });
        }

        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerLevelData:all:lang:${userLang}`,
          data,
        );

        return {
          data,
        };
      } else {
        return {
          data: [],
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getPlayerLevelInfo(level: number): Promise<AllPlayerLevelDoc> {
    const playerAllLevel = await this.findAllFromRedis();

    // console.log(playerAllLevel);

    if (level < 1) {
      return {
        levelName: '',
        requiredXp: 0,
        reward_type: AssetType.NAME_FRAME,
        reward_name: '',
        reward_image_no: 0,
        quantity: 0,
      };
    }

    return {
      levelName: playerAllLevel.data[level - 1].levelName,
      requiredXp: playerAllLevel.data[level - 1].requiredXp,
      reward_type: playerAllLevel.data[level - 1].reward_type,
      reward_name: playerAllLevel.data[level - 1].reward_name,
      reward_image_no: playerAllLevel.data[level - 1].reward_image_no,
      quantity: playerAllLevel.data[level - 1].quantity,
    };
  }

  async findPlayerLevel(xp: number) {
    const playerAllLevel = await this.findAllFromRedis();

    // console.log(playerAllLevel);

    const playerLevelInx = playerAllLevel.data.findIndex(
      (lvl) => xp <= lvl.requiredXp,
    );

    return {
      level: playerLevelInx + 1,
      data: playerAllLevel.data[playerLevelInx],
    };
  }

  async seedUserLevel() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return { ok: true };
    }

    await Promise.all(
      findUsers.map(async (usr) => {
        const userLevel = await this.findPlayerLevel(usr.totalXp);
        await this.userService.updateByIdDefault(String(usr._id), {
          level: userLevel.level,
          levelTarget: userLevel.data.requiredXp,
        });
      }),
    );

    return { ok: true };
  }
}
