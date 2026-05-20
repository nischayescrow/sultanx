import {
  BadGatewayException,
  BadRequestException,
  Inject,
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
import { FormateDate, GetUTCDate } from '@/utils/helperFunctions';
import { RewardService } from '../reward/reward.service';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class DailyRewardService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly rewardService: RewardService,
  ) {}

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
        reward_id: String(findDoc.reward_id),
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
      console.log('createDailyRewardDto: ', createDailyRewardDto);

      const findCycle = await this.dailyRewardRepo.findByDisplayName(
        createDailyRewardDto.displayName,
      );

      if (findCycle) {
        throw new BadRequestException(
          'Reward Cycle with given name already exist!',
        );
      }

      createDailyRewardDto.startDate = GetUTCDate(
        createDailyRewardDto.startDate,
      );

      createDailyRewardDto.endDate = GetUTCDate(createDailyRewardDto.endDate);

      createDailyRewardDto.rewards = await Promise.all(
        createDailyRewardDto.rewards.map(async (rwd) => {
          await this.rewardService.findById(rwd.reward_id);

          return {
            date: GetUTCDate(rwd.date),
            reward_id: rwd.reward_id,
          };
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

  async deleteDailyRewardCache(): Promise<void> {
    const stream1 = this.redis.scanStream({
      match: 'getDailyReward:*',
      count: 100,
    });

    for await (const keys of stream1) {
      if (!keys.length) continue;

      console.log(keys);

      await this.redis.unlink(...keys);
    }

    const stream2 = this.redis.scanStream({
      match: 'dailyRewardData:*',
      count: 100,
    });

    for await (const keys of stream2) {
      if (!keys.length) continue;

      console.log(keys);

      await this.redis.unlink(...keys);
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

      if (updateDailyRewardDto.rewards) {
        await Promise.all(
          updateDailyRewardDto.rewards.map(async (rwd) => {
            try {
              await this.rewardService.findById(rwd.reward_id);
            } catch (error) {
              if (
                error instanceof NotFoundException ||
                error instanceof BadRequestException
              ) {
                throw new BadRequestException(
                  `Invalid reward id of Date: ${FormateDate(rwd.date)?.split(' ')[0]}`,
                );
              }
            }
          }),
        );
      }

      console.log('updateDailyRewardDto: ', updateDailyRewardDto);

      await this.dailyRewardRepo.update(id, updateDailyRewardDto);

      //remove data from redis
      await this.deleteDailyRewardCache();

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
