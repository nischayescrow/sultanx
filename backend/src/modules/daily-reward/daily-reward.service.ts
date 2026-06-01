import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import {
  CreateDailyRewardDto,
  UpdateDailyRewardDto,
} from './dto/create-daily-reward.dto';
import { RewardDoc } from './types/daily-reward.type';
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

  async findAll(limit: number = 10, page: number = 1, all: boolean = false) {
    try {
      const findDocs = await this.dailyRewardRepo.findAll(limit, page, all);

      // console.log('findDocs-findAll: ', findDocs);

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

      // console.log(findDocs);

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
      // console.log('createDailyRewardDto-get: ', createDailyRewardDto);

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
          await Promise.all(
            rwd.reward_ids.map(async (rwId) => {
              await this.rewardService.findById(rwId);
            }),
          );

          return {
            date: GetUTCDate(rwd.date),
            reward_ids: rwd.reward_ids,
            bumper_reward: rwd.bumper_reward,
            reward_title_text: rwd.reward_title_text,
            reward_amt_text: rwd.reward_amt_text,
          };
        }),
      );

      // console.log('createDailyRewardDto-modified: ', createDailyRewardDto);

      const createdCycle =
        await this.dailyRewardRepo.create(createDailyRewardDto);

      // Deactive other cycles
      if (createdCycle.isActive) {
        await this.dailyRewardRepo.deactiveOthers(createdCycle.id);
      }

      return {
        message: 'Daily reward created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteRedisPattern(pattern: string): Promise<void> {
    const prefix = 'driftgame:';

    const stream = this.redis.scanStream({
      match: pattern,
      count: 100,
    });

    for await (const keys of stream) {
      if (!keys.length) continue;

      const cleanKeys = keys.map((key: string) =>
        key.startsWith(prefix) ? key.slice(prefix.length) : key,
      );

      await this.redis.unlink(...cleanKeys);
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
              await Promise.all(
                rwd.reward_ids.map(async (rwId) => {
                  await this.rewardService.findById(rwId);
                }),
              );
            } catch (error) {
              if (
                error instanceof NotFoundException ||
                error instanceof BadRequestException
              ) {
                throw new BadRequestException(
                  `Invalid reward id of Date: ${FormateDate(rwd.date)?.split(' ')[0]}`,
                );
              }

              throw error;
            }
          }),
        );
      }

      // console.log('updateDailyRewardDto: ', updateDailyRewardDto);

      await this.dailyRewardRepo.update(id, updateDailyRewardDto);

      //remove data from redis
      await this.deleteRedisPattern('driftgame:dailyRewardData:*');
      await this.deleteRedisPattern('driftgame:getDailyReward:user:*');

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
