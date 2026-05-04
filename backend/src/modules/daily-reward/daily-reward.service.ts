import {
  BadGatewayException,
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardDay } from './schemas/daily-reward.schema';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';
import { RewardDayDoc, RewardDoc } from './types/daily-reward.type';
import { FormateDateShort } from '@/utils/helperFunctions';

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
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards: findDoc.rewards,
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

      const data: RewardDoc = {
        id: findDoc.id,
        isActive: findDoc.isActive,
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards: findDoc.rewards,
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
      const findDoc = await this.dailyRewardRepo.findByDay(cycle_id, day);

      // console.log('findById', findDoc);

      if (!findDoc) {
        throw new NotFoundException('Daily reward do not found!');
      }

      const data: RewardDayDoc = {
        date: findDoc.date,
        reward_type: findDoc.reward_type,
        item_id: findDoc.item_id,
        amount: findDoc.amount,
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

      console.log('findDocs-findAll: ', findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      let data: RewardDoc[] = [];

      findDocs.data.map((doc) => {
        data.push({
          id: doc.id,
          isActive: doc.isActive,
          startDate: doc.startDate,
          endDate: doc.endDate,
          displayName: doc.displayName,
          rewards: doc.rewards,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        });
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

      console.log(findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      let data: RewardDoc[] = [];

      findDocs.data.map((doc) => {
        data.push({
          id: doc.id,
          isActive: doc.isActive,
          startDate: doc.startDate,
          endDate: doc.endDate,
          displayName: doc.displayName,
          rewards: doc.rewards,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        });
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
      const findCycle = await this.dailyRewardRepo.findByDisplayName(
        createDailyRewardDto.displayName,
      );

      if (findCycle) {
        throw new BadRequestException(
          'Reward Cycle with given name already exist!',
        );
      }

      createDailyRewardDto.startDate = new Date(
        FormateDateShort(createDailyRewardDto.startDate) + 'T00:00:00+03:00',
      );

      createDailyRewardDto.endDate = new Date(
        FormateDateShort(createDailyRewardDto.endDate) + 'T00:00:00+03:00',
      );

      createDailyRewardDto.rewards = createDailyRewardDto.rewards.map(
        (rwd) => ({
          ...rwd,
          date: new Date(FormateDateShort(rwd.date) + 'T00:00:00+03:00'),
        }),
      );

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

      if (updateDailyRewardDto.isActive && !findDoc.data.isActive) {
        await this.dailyRewardRepo.deactiveOthers(id);
      }

      if (updateDailyRewardDto.displayName) {
        const findDailyRewardCycles =
          await this.dailyRewardRepo.findByDisplayName(
            updateDailyRewardDto.displayName,
          );

        if (
          findDailyRewardCycles &&
          findDailyRewardCycles.id !== findDoc.data.id
        ) {
          throw new NotFoundException(
            'Daily reward already exist with given display name!',
          );
        }
      }

      console.log('updateDailyRewardDto: ', updateDailyRewardDto);

      await this.dailyRewardRepo.update(id, updateDailyRewardDto);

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
