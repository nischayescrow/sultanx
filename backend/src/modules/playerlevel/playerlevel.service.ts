import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PlayerLevelDocument } from './schemas/playerLevel.schema';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { PlayerLevelRepository } from './repository/playerlevel.repository';
import {
  AllPlayerLevelDoc,
  PlayerLevelDocType,
  PlayerLevelFullDocType,
} from './types/playerLevel.type';
import { UserService } from '../user/user.service';
import { RewardService } from '../reward/reward.service';
import { RewardCurrType, RewardType } from '../reward/schemas/reward.schema';
import { ItemType } from '../item/schemas/item.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class PlayerlevelService {
  constructor(
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardService: RewardService,
    private readonly gameSettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerLevelData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerLevelFullDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayerLevel = await this.playerLevelRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: PlayerLevelFullDocType = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        displayName: findPlayerLevel.displayName,
        xpToLevel: findPlayerLevel.xpToLevel,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`playerLevelData:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //Give player level info. from mongodb
  async findByLevelNo(level: number, lang: Language) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerLevelData:level:${level}:lang:${lang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerLevelDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayerLevel = await this.playerLevelRepo.findByLevelNo(level);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: PlayerLevelDocType = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        displayName: await this.localService.translate(
          findPlayerLevel.displayName,
          lang,
        ),
        xpToLevel: findPlayerLevel.xpToLevel,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(
        `playerLevelData:level:${level}:lang:${lang}`,
        data,
      );

      return {
        data,
      };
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

      const findPlayerLevels = await this.playerLevelRepo.findAll();
      const BASE_XP = parseFloat(process.env.LEVEL_BASE_XP!);
      let NEXT_TARGET = 0;
      const MULTIPLIER = parseFloat(process.env.LEVEL_MUTIPLIER!);

      let data: AllPlayerLevelDoc[] = [];

      if (findPlayerLevels && findPlayerLevels.length > 0) {
        for (let lvl of findPlayerLevels) {
          const findReward = await this.rewardService.getRewardAndItem(
            String(lvl.reward_id),
            userLang,
          );
          const isItem = findReward.reward.reward_type === RewardType.ITEM;
          NEXT_TARGET += Math.round(
            BASE_XP * Math.pow(MULTIPLIER, lvl.level - 1),
          );

          // console.log('Level: ', lvl.level, ' : ', NEXT_TARGET);

          data.push({
            levelName: await this.localService.translate(
              lvl.displayName,
              userLang,
            ),
            requiredXp: NEXT_TARGET,
            reward_type: isItem
              ? (findReward.item?.type as ItemType)
              : (findReward.reward.currency_type as RewardCurrType),
            reward_name: isItem
              ? findReward.item?.name
              : findReward.reward.currency_name,
            reward_image_no: findReward.reward.image_no,
            quantity: findReward.reward.quantity,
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
        reward_type: ItemType.NAME_FRAME,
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
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        const userLevel = await this.findPlayerLevel(usr.totalXp);
        await this.userService.updateById(usr.id, {
          level: userLevel.level,
          level_target: userLevel.data.requiredXp,
        });
      }),
    );

    return { ok: true };
  }
}
