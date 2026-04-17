import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { DailyRewardDocument, RewardDay } from './schemas/daily-reward.schema';
import { RewardDoc } from './types/daily-reward.type';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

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
      const data: RewardDoc = {
        id: findDoc.id,
        isActive: findDoc.isActive,
        version: findDoc.version,
        rewards: findDoc.rewards,
        createdAt: findDoc.createdAt as Date,
        updatedAt: findDoc.updatedAt as Date,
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

      const data: RewardDoc = {
        id: findDoc.id,
        isActive: findDoc.isActive,
        version: findDoc.version,
        rewards: findDoc.rewards,
        createdAt: findDoc.createdAt as Date,
        updatedAt: findDoc.updatedAt as Date,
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
      const findDoc = await this.dailyRewardRepo.findByDay(cycle_id, day);

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily reward do not found!');
      }

      const data: RewardDay = {
        day: findDoc.day,
        reward_type: findDoc.reward_type,
        item_id: findDoc.item_id,
        amount: findDoc.amount,
        isSpecial: findDoc.isSpecial,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
