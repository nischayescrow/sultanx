import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import {
  BumperReward,
  DailyRewardDocument,
  RewardDay,
} from './schemas/daily-reward.schema';
import {
  BumperRewardResDoc,
  RewardDayResDoc,
  RewardDoc,
  RewardResDoc,
} from './types/daily-reward.type';
import { GetCurrentWeek } from '@/utils/helperFunctions';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';

@Injectable()
export class DailyRewardService {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  // <====================== Daily rewards ======================>
  async findById(id: string) {
    try {
      let findDoc: DailyRewardDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardData:${id}`,
      );

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.findById(id);

        //Store data in redis for 4 hr
        await this.redisService.set(`dailyRewardData:${id}`, findDoc);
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

  async getActiveCycle(lang: Language) {
    try {
      let findDoc: DailyRewardDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardData:currentCycle`,
      );

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.getActiveOne();

        //Store data in redis for 4 hr
        await this.redisService.set(`dailyRewardData:currentCycle`, findDoc);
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

      const RewardDayDocs: RewardDayResDoc[] = await Promise.all(
        rewards.map(async (rwd) => {
          let rewardDoc: RewardDayResDoc = {
            date: rwd.date,
            reward_ids: rwd.reward_ids.map((rid) => String(rid)),
            reward_title_text: await this.localService.translate(
              rwd.reward_title_text,
              lang,
            ),
            reward_amt_text: await this.localService.translate(
              rwd.reward_title_text,
              lang,
            ),
          };

          if (rwd.bumper_reward && rwd.bumper_reward.bumper_reward_ids) {
            rewardDoc.bumper_reward = {
              bumper_reward_ids: rwd.bumper_reward.bumper_reward_ids.map(
                (bRid) => String(bRid),
              ) as string[],
              bmp_title_text: await this.localService.translate(
                rwd.bumper_reward.bmp_title_text,
                lang,
              ),
              bmp_amt_text: await this.localService.translate(
                rwd.bumper_reward.bmp_amt_text,
                lang,
              ),
            };
          }

          return rewardDoc;
        }),
      );

      // console.log('RewardDayDocs: ', RewardDayDocs);

      const data: RewardResDoc = {
        id: findDoc.id ?? findDoc._id,
        isActive: findDoc.isActive,
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards: RewardDayDocs,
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

  async findByDay(day: number, lang: Language): Promise<RewardDayResDoc> {
    try {
      const findDoc = await this.getActiveCycle(lang);

      const data = findDoc.data.rewards[day - 1];

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findBumperReward(lang: Language): Promise<{
    bumper_reward: BumperRewardResDoc | undefined;
  }> {
    try {
      const findDoc = await this.getActiveCycle(lang);

      const bumper_reward: BumperRewardResDoc | undefined =
        findDoc.data.rewards[findDoc.data.rewards.length - 1].bumper_reward;

      return {
        bumper_reward,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
