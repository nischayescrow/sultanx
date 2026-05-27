import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { DailyRewardDocument, RewardDay } from './schemas/daily-reward.schema';
import { RewardDoc } from './types/daily-reward.type';
import { GetCurrentWeek } from '@/utils/helperFunctions';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { Types } from 'mongoose';

@Injectable()
export class DailyRewardService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly dailyRewardRepo: DailyRewardRepository,
  ) {}

  // <====================== Daily rewards ======================>
  async findById(id: string) {
    try {
      let findDoc: DailyRewardDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`dailyRewardData:${id}`);

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.findById(id);

        //Store data in redis for 4 hr
        await this.redis.set(
          `dailyRewardData:${id}`,
          JSON.stringify(findDoc),
          'EX',
          4 * 60 * 60,
        );
      }

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily rewards do not found!');
      }

      const { weekStartAt, weekEndAt } = GetCurrentWeek(
        findDoc.startDate,
        findDoc.endDate,
      );

      const rewards: RewardDay[] = findDoc.rewards.filter(
        (rwd) =>
          new Date(rwd.date).getTime() >= new Date(weekStartAt).getTime() &&
          new Date(rwd.date).getTime() <= new Date(weekEndAt).getTime(),
      );

      const data: RewardDoc = {
        id: findDoc.id,
        isActive: findDoc.isActive,
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getActiveCycle() {
    try {
      let findDoc: DailyRewardDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `dailyRewardData:currentCycle`,
      );

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.getActiveOne();

        //Store data in redis for 4 hr
        await this.redis.set(
          `dailyRewardData:currentCycle`,
          JSON.stringify(findDoc),
          'EX',
          4 * 60 * 60,
        );
      }

      // console.log('getActiveCycle-findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily rewards do not found!');
      }

      const { weekStartAt, weekEndAt } = GetCurrentWeek(
        new Date(findDoc.startDate),
        new Date(findDoc.endDate),
      );

      // console.log('weekStartAt', weekStartAt, 'weekEndAt', weekEndAt);

      const rewards: RewardDay[] = findDoc.rewards.filter(
        (rwd) =>
          new Date(rwd.date).getTime() >= new Date(weekStartAt).getTime() &&
          new Date(rwd.date).getTime() <= new Date(weekEndAt).getTime(),
      );

      // console.log('filtered-rewards', rewards);

      const data: RewardDoc = {
        id: findDoc.id ?? findDoc._id,
        isActive: findDoc.isActive,
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByDay(day: number): Promise<RewardDay> {
    try {
      const findDoc = await this.getActiveCycle();

      const data = findDoc.data.rewards[day - 1];

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findBumperRewardIds(): Promise<{
    reward_ids: Types.ObjectId[] | undefined;
  }> {
    try {
      const findDoc = await this.getActiveCycle();

      const bumper_reward_ids =
        findDoc.data.rewards[findDoc.data.rewards.length - 1].bumper_reward
          ?.bumper_reward_ids;

      return {
        reward_ids: bumper_reward_ids,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
