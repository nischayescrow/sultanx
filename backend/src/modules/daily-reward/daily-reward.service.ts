import { Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { DailyRewardDocument, RewardDay } from './schemas/daily-reward.schema';
import { RewardDoc } from './types/daily-reward.type';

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

  async findAll(limit: number = 10, page: number = 1, all: boolean = false) {
    try {
      const findDocs = await this.dailyRewardRepo.findAll(limit, page, all);

      // console.log(findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: RewardDoc[] = findDocs.data.map((doc) => {
        return {
          id: doc.id,
          isActive: doc.isActive,
          version: doc.version,
          rewards: doc.rewards,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        };
      });

      return {
        data,
        total: findDocs.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
