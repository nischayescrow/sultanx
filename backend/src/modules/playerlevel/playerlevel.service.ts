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
} from './types/playerLevel.type';
import { UserService } from '../user/user.service';
import { RewardService } from '../reward/reward.service';
import { RewardType } from '../reward/schemas/reward.schema';

@Injectable()
export class PlayerlevelService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly playerLevelRepo: PlayerLevelRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardService: RewardService,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`playerLevelData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findPlayerLevel = await this.playerLevelRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findPlayerLevel) {
        throw new NotFoundException('Player level do not found!');
      }

      const data: PlayerLevelDocType = {
        id: findPlayerLevel.id,
        level: findPlayerLevel.level,
        displayName: findPlayerLevel.displayName,
        xpToLevel: findPlayerLevel.xpToLevel,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `playerLevelData:${id}`,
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

  async findByLevelNo(level: number) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `playerLevelData:level:${level}`,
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
        displayName: findPlayerLevel.displayName,
        xpToLevel: findPlayerLevel.xpToLevel,
        reward_id: findPlayerLevel.reward_id,
        status: findPlayerLevel.status,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `playerLevelData:level:${level}`,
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

  async findAll() {
    try {
      const findPlayerLevels = await this.playerLevelRepo.findAll();

      let data: AllPlayerLevelDoc[] = [];

      if (findPlayerLevels && findPlayerLevels.length > 0) {
        data = await Promise.all(
          findPlayerLevels.map(async (lvl) => {
            const findReward = await this.rewardService.getRewardAndItem(
              String(lvl.reward_id),
            );
            const isItem = findReward.reward.reward_type === RewardType.ITEM;

            return {
              levelName: lvl.displayName,
              requiredXp: lvl.xpToLevel,
              reward_type: isItem
                ? findReward.item?.type
                : findReward.reward.currency_type,
              reward_name: isItem
                ? findReward.item?.name
                : findReward.reward.currency_name,
              reward_image_no: findReward.reward.image_no,
              quantity: findReward.reward.quantity,
            };
          }),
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

  async seedUserLevel() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.userService.updateById(usr.id, { level: 1 });
      }),
    );

    return { ok: true };
  }
}
