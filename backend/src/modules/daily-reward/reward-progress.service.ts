import { Injectable, NotFoundException } from '@nestjs/common';
import { RewardProgressRepository } from './repository/reward-progress.repository';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './dto/create-reward-progress.dto';
import { DailyRewardService } from './daily-reward.service';
import { RewardProgress } from './schemas/reward-progress.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class RewardProgressService {
  constructor(
    private readonly rewardProgressRepo: RewardProgressRepository,
    private readonly dailyRewardService: DailyRewardService,
    private readonly redisService: RedisService,
  ) {}

  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  private async writeThroughProgress(doc: any) {
    const cacheDoc = this.toCacheDoc(doc);
    const id = String(cacheDoc._id ?? cacheDoc.id);
    const userId = String(cacheDoc.userId);

    await Promise.all([
      this.redisService.set(`dailyRewardProgressData:${id}`, cacheDoc),
      this.redisService.set(`dailyRewardProgressData:user:${userId}`, cacheDoc),
      this.redisService.delLangKeys(`getDailyReward:user:${userId}`),
    ]);
  }

  private async deleteProgressCaches(id: string, userId: string) {
    await Promise.all([
      this.redisService.del(`dailyRewardProgressData:${id}`),
      this.redisService.del(`dailyRewardProgressData:user:${userId}`),
      this.redisService.delLangKeys(`getDailyReward:user:${userId}`),
    ]);
  }

  // <====================== Rewards progress ======================>
  async findById(id: string, projection?: MongoProjection) {
    try {
      let findDoc: MongoEntity<RewardProgress> | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardProgressData:${id}`,
      );

      if (getDataFromRedis && !projection) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.rewardProgressRepo.findById(id);

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(`dailyRewardProgressData:${id}`, findDoc);
        }
      }

      if (!findDoc) {
        console.log('Reward progress document do not found!', id);
        throw new NotFoundException('Reward progress document do not found!');
      }

      return {
        data: findDoc,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, projection?: MongoProjection) {
    try {
      let findDoc: MongoEntity<RewardProgress> | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardProgressData:user:${user_id}`,
      );

      if (getDataFromRedis && !projection) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.rewardProgressRepo.findByUserId(user_id);

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(
            `dailyRewardProgressData:user:${user_id}`,
            findDoc,
          );
        }
      }

      if (!findDoc) {
        console.log('Reward progress document do not found!', user_id);
        throw new NotFoundException('Reward progress document do not found!');
      }

      return {
        data: findDoc,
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

      activeCycle.data.rewards.some((rwd, inx) => {
        const rewardDate = new Date(rwd.date);
        rewardDate.setUTCHours(0, 0, 0, 0);

        if (TODAY.getTime() === rewardDate.getTime()) {
          createRewardProgressDto.currentDay = inx + 1;
          return true;
        }
      });

      const created = await this.rewardProgressRepo.create(
        createRewardProgressDto,
      );
      await this.writeThroughProgress(created);
      return created;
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
      const updated = await this.rewardProgressRepo.update(
        id,
        updateRewardProgressDto,
      );

      await this.writeThroughProgress(updated);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const deleted = await this.rewardProgressRepo.delete(id);

      await this.deleteProgressCaches(id, String(deleted.userId));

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
      let progressId: string | undefined;
      try {
        const existing = await this.rewardProgressRepo.findByUserId(user_id, {
          _id: 1,
        });
        progressId = String(existing._id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      await this.rewardProgressRepo.deleteByUserId(user_id);

      if (progressId) {
        await this.deleteProgressCaches(progressId, user_id);
      } else {
        await Promise.all([
          this.redisService.del(`dailyRewardProgressData:user:${user_id}`),
          this.redisService.delLangKeys(`getDailyReward:user:${user_id}`),
        ]);
      }

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  //need some changes in this api, becuase there is bug in reset daily reward progress
  async resetAllUserDailyReward() {
    try {
      dayjs.extend(utc);
      dayjs.extend(timezone);

      const TODAY = new Date(Date.now());
      TODAY.setUTCHours(0, 0, 0, 0);

      const RIYADH_TZ: string = 'Asia/Riyadh';

      const CurrentTime = dayjs().tz(RIYADH_TZ).add(1, 'minute').utc().toDate();

      console.log('Time right now in Riyadh: ', CurrentTime);
      console.log('Time right now in Server: ', new Date(Date.now()));

      let activeRewardCycle = await this.dailyRewardService.getActiveCycle(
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
        CurrentTime.getTime() > activeCycEndDate.getTime(),
      );

      //if cycle ended then update cycle itself
      if (CurrentTime.getTime() > activeCycEndDate.getTime()) {
        const [currentFullCycle, nextRewardCycles] = await Promise.all([
          this.dailyRewardService.findByIdFullDoc(activeRewardCycle.data._id),
          this.dailyRewardService.getNextCycle(),
        ]);

        if (nextRewardCycles === null) {
          const noOfDays = currentFullCycle.rewards.length;

          console.log('noOfDays: ', noOfDays);

          const NewRewards: { date: Date }[] = [];

          let currDate = new Date(activeRewardCycle.data.endDate);
          currDate.setUTCHours(0, 0, 0, 0);

          for (let i = 0; i < noOfDays; i++) {
            currDate = new Date(currDate.getTime() + 24 * 60 * 60 * 1000);
            NewRewards.push({ date: currDate });
          }

          console.log('NewRewards: ', NewRewards);

          await this.dailyRewardService.updateById(activeRewardCycle.data._id, {
            isActive: true,
            startDate: NewRewards[0].date,
            endDate: NewRewards[NewRewards.length - 1].date,
            rewards: NewRewards.map((doc) => ({ date: doc.date })),
          });
        } else {
          await this.dailyRewardService.updateById(nextRewardCycles.id, {
            isActive: true,
          });
        }

        activeRewardCycle = await this.dailyRewardService.getActiveCycle(
          Language.ENGLISH,
        );
      }

      //reset all user daily-reward-progress
      const getAllUserRewardProgress = await this.rewardProgressRepo.findAll();

      if (getAllUserRewardProgress && !getAllUserRewardProgress.length) {
        return;
      }

      const currentDay =
        activeRewardCycle.data.rewards.findIndex(
          (rwd) => rwd.date.getTime() === TODAY.getTime(),
        ) + 1;

      console.log('currentDay: ', currentDay);

      await Promise.all(
        getAllUserRewardProgress.map(async (doc) => {
          // const lastClaimedAt = doc.lastClaimedAt
          //   ? new Date(doc.lastClaimedAt)
          //   : new Date(Date.now());
          // lastClaimedAt.setUTCHours(0, 0, 0, 0);

          // const isMoreThen7Days: boolean =
          //   CurrentTime.getTime() - lastClaimedAt.getTime() >=
          //   7 * 24 * 60 * 60 * 1000;

          // Reset daily reward
          let updatedData: UpdateRewardProgressDto = {
            currentDay,
            claimStateMask: doc.claimStateMask,
            bumperRewardClaimed: doc.bumperRewardClaimed,
          };

          // // update user reward progress
          // if (!isMoreThen7Days) {
          //   updatedData.currentDay = doc.currentDay < 7 ? currentDay : 1;
          //   updatedData.claimStateMask =
          //     doc.currentDay >= 7
          //       ? updatedData.claimStateMask
          //       : doc.claimStateMask;
          // }

          if (currentDay === 1) {
            updatedData.currentDay = 1;
            updatedData.claimStateMask = 0;
            updatedData.bumperRewardClaimed = false;
          }

          await this.updateById(doc.id, updatedData);
        }),
      );

      //remove data from redis
      await Promise.all([
        this.redisService.delPattern('dailyRewardData:*'),
        this.redisService.delPattern('getDailyReward:user:*'),
      ]);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
