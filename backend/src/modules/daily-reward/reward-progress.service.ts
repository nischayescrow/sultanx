import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './dto/create-reward-progress.dto';
import { RewardProgressDoc } from './types/daily-reward.type';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgressDocument } from './schemas/reward-progress.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';

@Injectable()
export class RewardProgressService {
  constructor(
    private readonly rewardProgressRepo: RewardProgressRepository,
    private readonly dailyRewardService: DailyRewardService,
    private readonly redisService: RedisService,
  ) {}

  // <====================== Rewards progress ======================>
  async findById(id: string) {
    try {
      let findDoc: RewardProgressDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardProgressData:${id}`,
      );

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.rewardProgressRepo.findById(id);

        //Store data in redis for 4 hr
        await this.redisService.set(`dailyRewardProgressData:${id}`, findDoc);
      }

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const data: RewardProgressDoc = {
        id: findDoc.id ?? findDoc._id,
        user_id: String(findDoc.user_id),
        cycle_id: String(findDoc.cycle_id),
        claimState: findDoc.claimState,
        currentDay: findDoc.currentDay,
        lastClaimedAt: findDoc.lastClaimedAt,
        claimedToday: findDoc.claimedToday,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, timestamps: boolean = false) {
    try {
      let findDoc: RewardProgressDocument | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardProgressData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.rewardProgressRepo.findByUserId(user_id);

        //Store data in redis for 4 hr
        await this.redisService.set(
          `dailyRewardProgressData:user:${user_id}`,
          findDoc,
        );
      }

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const data: RewardProgressDoc = {
        id: findDoc.id ?? findDoc._id,
        user_id: String(findDoc.user_id),
        cycle_id: String(findDoc.cycle_id),
        claimState: findDoc.claimState,
        currentDay: findDoc.currentDay,
        lastClaimedAt: findDoc.lastClaimedAt,
        claimedToday: findDoc.claimedToday,
      };

      return {
        data: timestamps
          ? {
              ...data,
              createdAt: findDoc.createdAt,
              updatedAt: findDoc.updatedAt,
            }
          : data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardProgressDto: CreateRewardProgressDto) {
    try {
      const TODAY = new Date(Date.now());
      TODAY.setUTCHours(0, 0, 0, 0);
      const activeCycle = await this.dailyRewardService.getActiveCycle(
        Language.ENGLISH,
      );

      if (!createRewardProgressDto.cycle_id) {
        createRewardProgressDto.cycle_id = activeCycle.data.id;
      }

      activeCycle.data.rewards.some((rwd, inx) => {
        const rewardDate = new Date(rwd.date);
        rewardDate.setUTCHours(0, 0, 0, 0);

        // console.log(TODAY, rewardDate);

        if (TODAY.getTime() === rewardDate.getTime()) {
          createRewardProgressDto.currentDay = inx + 1;
          return true;
        } else {
          return false;
        }
      });

      await this.rewardProgressRepo.create(createRewardProgressDto);

      return {
        message: 'Reward progress document created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateRewardProgressDto: UpdateRewardProgressDto,
  ) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc || !findDoc.data) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      const updated = await this.rewardProgressRepo.update(
        id,
        updateRewardProgressDto,
      );

      // Remove data from redis
      await this.redisService.del(`dailyRewardProgressData:${id}`);
      await this.redisService.del(
        `dailyRewardProgressData:user:${findDoc.data.user_id}`,
      );
      await this.redisService.delPattern(
        `getDailyReward:user:${findDoc.data.user_id}:*`,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Reward progress document do not found!');
      }

      await this.rewardProgressRepo.delete(id);

      // Remove data from redis
      await this.redisService.del(`dailyRewardProgressData:${id}`);
      await this.redisService.del(
        `dailyRewardProgressData:user:${findDoc.data.user_id}`,
      );
      await this.redisService.delPattern(
        `getDailyReward:user:${findDoc.data.user_id}:*`,
      );

      return {
        message: 'Reward progress document deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const findDoc = await this.rewardProgressRepo.findByUserId(user_id);

      if (!findDoc) {
        return;
      }

      await this.deleteById(findDoc.id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async resetAllUserDailyReward() {
    try {
      dayjs.extend(utc);
      dayjs.extend(timezone);

      const RIYADH_TZ: string = 'Asia/Riyadh';

      const Today_Start = dayjs().tz(RIYADH_TZ).utc().toDate();

      console.log(
        'Time right now in Riyadh: ',
        Today_Start,
        new Date(Date.now()).toLocaleString(),
      );

      const activeRewardCycle = await this.dailyRewardService.getActiveCycle(
        Language.ENGLISH,
      );

      let activeCycEndDate = dayjs(activeRewardCycle.data.endDate)
        .tz(RIYADH_TZ)
        .endOf('day')
        .utc()
        .toDate();

      console.log('Cycle Ends at: : ', activeCycEndDate);

      const NextDay = dayjs(
        new Date(activeCycEndDate.getTime() + 24 * 60 * 60 * 1000),
      )
        .tz(RIYADH_TZ)
        .startOf('day')
        .utc()
        .toDate();

      console.log('Time Next day in Riyadh: ', NextDay);

      console.log(
        'isCycleFinished: ',
        activeCycEndDate.getTime() < NextDay.getTime(),
        Today_Start.getTime() > activeCycEndDate.getTime(),
      );

      if (Today_Start.getTime() > activeCycEndDate.getTime()) {
        const currentFullCycle = await this.dailyRewardService.findByIdFullDoc(
          activeRewardCycle.data.id,
        );

        const nextRewardCycles = await this.dailyRewardService.getNextCycle();
        console.log('nextRewardCycles: ', nextRewardCycles);

        if (nextRewardCycles === null) {
          const noOfDays =
            currentFullCycle.endDate.getDate() -
            currentFullCycle.startDate.getDate();

          console.log('noOfDays: ', noOfDays);

          const NextEndDate = new Date(Date.now());
          NextEndDate.setDate(new Date().getDate() + noOfDays);

          console.log('NextEndDate: ', NextEndDate);

          const NewRewards: { date: Date }[] = [];

          let currDate = new Date(activeRewardCycle.data.endDate);
          currDate.setUTCHours(0, 0, 0, 0);

          for (let i = 0; i <= noOfDays; i++) {
            currDate = new Date(currDate.getTime() + 24 * 60 * 60 * 1000);
            NewRewards.push({ date: currDate });
          }

          console.log('NewRewards: ', NewRewards);

          await this.dailyRewardService.updateById(activeRewardCycle.data.id, {
            isActive: true,
            startDate: new Date(),
            endDate: NextEndDate,
            rewards: NewRewards.map((doc) => ({ date: doc.date })),
          });
        } else {
          await this.dailyRewardService.updateById(nextRewardCycles.id, {
            isActive: true,
          });
        }
      }

      const getAllUserRewardProgress = await this.rewardProgressRepo.findAll();

      if (getAllUserRewardProgress && !getAllUserRewardProgress.length) {
        return;
      }

      await Promise.all(
        getAllUserRewardProgress.map(async (doc) => {
          const lastClaimedAt = doc.lastClaimedAt
            ? new Date(doc.lastClaimedAt)
            : new Date(Date.now());
          lastClaimedAt.setUTCHours(0, 0, 0, 0);

          const isMoreThen7Days: boolean =
            Today_Start.getTime() - lastClaimedAt.getTime() >=
            7 * 24 * 60 * 60 * 1000;

          // console.log('isMoreThen7Days: ', isMoreThen7Days);

          // Reset daily reward
          let updatedData = {
            cycle_id: activeRewardCycle.data.id,
            currentDay: 1,
            claimState: {
              day1: false,
              day2: false,
              day3: false,
              day4: false,
              day5: false,
              day6: false,
              day7: false,
              bumper_reward_claimed: false,
            },
            claimedToday: false,
          };

          // update user reward progress
          if (!isMoreThen7Days) {
            updatedData.cycle_id =
              doc.currentDay >= 7
                ? activeRewardCycle.data.id
                : String(doc.cycle_id);
            updatedData.currentDay =
              doc.currentDay < 7 ? doc.currentDay + 1 : 1;
            updatedData.claimState =
              doc.currentDay >= 7 ? updatedData.claimState : doc.claimState;
            updatedData.claimedToday = false;
          }

          await this.updateById(doc.id, updatedData);
        }),
      );

      //remove data from redis
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
