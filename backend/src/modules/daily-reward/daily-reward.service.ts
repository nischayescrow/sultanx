import {
  BadGatewayException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import { RewardDay } from './schemas/daily-reward.schema';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';
import {
  RewardDayDoc,
  RewardDoc,
  RewardSearchDoc,
} from './types/daily-reward.type';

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

      const data: RewardDayDoc = {
        day: findDoc.day,
        reward_type: findDoc.reward_type,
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

      console.log('findDocs-findAll: ', findDocs);

      if (!findDocs || !findDocs.data || findDocs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      let data: RewardSearchDoc[] = [];

      findDocs.data.map((doc) => {
        let tempDoc: RewardSearchDoc = {
          id: doc.id,
          isActive: doc.isActive,
          version: doc.version,
          day: [],
          reward_type: [],
          item_id: [],
          amount: [],
          isSpecial: [],
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        };

        doc.rewards.map((r) => {
          tempDoc.day.push(r.day);
          tempDoc.reward_type.push(r.reward_type);
          tempDoc.item_id.push(r.item_id);
          tempDoc.amount.push(r.amount);
          tempDoc.isSpecial.push(r.isSpecial);
        });

        data.push(tempDoc);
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

      let data: RewardSearchDoc[] = [];

      findDocs.data.map((doc) => {
        let tempDoc: RewardSearchDoc = {
          id: doc.id,
          isActive: doc.isActive,
          version: doc.version,
          day: [],
          reward_type: [],
          item_id: [],
          amount: [],
          isSpecial: [],
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
        };

        doc.rewards.map((r) => {
          tempDoc.day.push(r.day);
          tempDoc.reward_type.push(r.reward_type);
          tempDoc.item_id.push(r.item_id);
          tempDoc.amount.push(r.amount);
          tempDoc.isSpecial.push(r.isSpecial);
        });

        data.push(tempDoc);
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
      const findSetting = await this.dailyRewardRepo.findByVersion(
        createDailyRewardDto.version,
      );

      if (findSetting) {
        throw new NotFoundException(
          'Daily reward already exist with given version!',
        );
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

      if (updateDailyRewardDto.version !== undefined) {
        const findDocByVersion = await this.dailyRewardRepo.findByVersion(
          updateDailyRewardDto.version,
        );

        if (findDocByVersion && findDocByVersion.id !== findDoc.data.id) {
          throw new BadGatewayException(
            'Daily reward already exist with given version!',
          );
        }
      }

      if (updateDailyRewardDto.isActive && !findDoc.data.isActive) {
        await this.dailyRewardRepo.deactiveOthers(id);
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
