import {
  BadGatewayException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardHistoryRepository } from './repository/reward-history.repository';
import { RewardProgressRepository } from './repository/reward-progress.repository copy';
import { DailyRewardDocument } from './schemas/daily-reward.schema';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';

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

      const data: Partial<DailyRewardDocument> & { id: string } = {
        id: findDoc.id,
        day: findDoc.day,
        reward_type: findDoc.reward_type,
        amount: findDoc.amount,
        isSpecial: findDoc.isSpecial,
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

  async findAll(limit: number = 10, page: number = 1) {
    try {
      const findDocs = await this.dailyRewardRepo.findAll(limit, page);

      // console.log(findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data = findDocs.data.map((doc) => {
        return {
          id: doc.id,
          day: doc.day,
          reward_type: doc.reward_type,
          amount: doc.amount,
          isSpecial: doc.isSpecial,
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

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findDocs = await this.dailyRewardRepo.search(text, limit, page);

      // console.log(findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data = findDocs.data.map((doc) => {
        return {
          id: doc.id,
          day: doc.day,
          reward_type: doc.reward_type,
          amount: doc.amount,
          isSpecial: doc.isSpecial,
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

  async create(createDailyRewardDto: CreateDailyRewardDto) {
    try {
      const findSetting = await this.dailyRewardRepo.findByDay(
        createDailyRewardDto.day,
      );

      if (findSetting) {
        throw new NotFoundException('Daily reward already exist!');
      }

      await this.dailyRewardRepo.create(createDailyRewardDto);

      return {
        message: 'Daily reward created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateDailyRewardDto: UpdateDailyRewardDto) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc || !findDoc.data) {
        throw new NotFoundException('Daily reward do not found!');
      }

      if (updateDailyRewardDto.day !== undefined) {
        const findDocByDay = await this.dailyRewardRepo.findByDay(
          updateDailyRewardDto.day,
        );

        if (findDocByDay && findDocByDay.id !== findDoc.data.id) {
          throw new BadGatewayException('Reward already exist with that day!');
        }
      }

      const updated = await this.dailyRewardRepo.update(
        id,
        updateDailyRewardDto,
      );

      return {
        status: true,
        message: 'Daily reward updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Daily reward do not found!');
      }

      await this.dailyRewardRepo.delete(id);

      return {
        message: 'Daily reward deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
