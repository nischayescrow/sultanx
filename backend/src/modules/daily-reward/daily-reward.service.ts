import { Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { DailyRewardDocument } from './schemas/daily-reward.schema';
import { DailyRewardDoc } from './types/daily-reward.type';

@Injectable()
export class DailyRewardService {
  constructor(private readonly dailyRewardRepo: DailyRewardRepository) {}

  // <====================== Daily rewards ======================>
  async findById(id: string) {
    try {
      const findDoc = await this.dailyRewardRepo.findById(id);

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily reward do not found!');
      }

      const data: DailyRewardDoc = {
        id: findDoc.id,
        day: findDoc.day,
        reward_type: findDoc.reward_type,
        amount: findDoc.amount,
        isSpecial: findDoc.isSpecial,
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

  async findByDay(day: number) {
    try {
      const findDoc = await this.dailyRewardRepo.findByDay(day);

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily reward do not found!');
      }

      const data: DailyRewardDoc = {
        id: findDoc.id,
        day: findDoc.day,
        reward_type: findDoc.reward_type,
        amount: findDoc.amount,
        isSpecial: findDoc.isSpecial,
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

  async findAll(limit: number = 10, page: number = 1, all: boolean = false) {
    try {
      const findDocs = await this.dailyRewardRepo.findAll(limit, page, all);

      // console.log(findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data = findDocs.data.map((doc) => {
        return {
          day: doc.day,
          reward_type: doc.reward_type,
          amount: doc.amount,
          isSpecial: doc.isSpecial,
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
