import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { DailyRewardDocument, RewardDay } from './schemas/daily-reward.schema';
import { RewardDoc } from './types/daily-reward.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { GetCurrentWeek } from '@/utils/helperFunctions';

@Injectable()
export class DailyRewardService {
  constructor(private readonly dailyRewardRepo: DailyRewardRepository) {}

  // <====================== Daily rewards ======================>
  async findById(id: string) {
    try {
      const findDoc = await this.dailyRewardRepo.findById(id);

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily rewards do not found!');
      }

      const { weekStartAt, weekEndAt } = GetCurrentWeek(
        findDoc.startDate,
        findDoc.endDate,
        new Date(Date.now()),
      );

      const rewards: RewardDay[] = findDoc.rewards.filter(
        (rwd) => rwd.date >= weekStartAt && rwd.date <= weekEndAt,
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
      const findDoc = await this.dailyRewardRepo.getActiveOne();

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily rewards do not found!');
      }

      const { weekStartAt, weekEndAt } = GetCurrentWeek(
        findDoc.startDate,
        findDoc.endDate,
        new Date(Date.now()),
      );

      console.log('weekStartAt', weekStartAt, 'weekEndAt', weekEndAt);

      const rewards: RewardDay[] = findDoc.rewards.filter(
        (rwd) => rwd.date >= weekStartAt && rwd.date <= weekEndAt,
      );

      console.log('filtered-rewards', rewards);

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

  async findByDay(cycle_id: string, day: number) {
    try {
      const findDoc = await this.getActiveCycle();

      const data = findDoc.data.rewards[day - 1];

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
