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
import {
  DAILY_REWARD_TZ,
  getRiyadhCalendarDayUtc,
  isSameRiyadhCalendarDay,
  resolveCurrentDayInCycle,
} from './utils/daily-reward-date.util';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LxpBoostService } from '../lxp-boost/lxp-boost.service';
import { DailyClaimRepository } from './repository/daily-claim.repository';

@Injectable()
export class RewardProgressService {
  constructor(
    private readonly rewardProgressRepo: RewardProgressRepository,
    private readonly dailyRewardService: DailyRewardService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
    private readonly dailyClaims: DailyClaimRepository,
    private readonly lxpBoosts: LxpBoostService,
  ) {}

  /** Maps internal model shape to client or engine format. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  /** Internal: write through progress. */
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

  /** Removes document(s) and related cache entries. */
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

  /** Lists progress/history rows for one user. */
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

  /** Persists a new document from the DTO payload. */
  async create(createRewardProgressDto: CreateRewardProgressDto) {
    try {
      const activeCycle = await this.dailyRewardService.getActiveCycle(
        Language.ENGLISH,
      );

      const today = getRiyadhCalendarDayUtc();
      activeCycle.data.rewards.some((rwd, inx) => {
        if (isSameRiyadhCalendarDay(rwd.date, today)) {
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

  /** Applies a partial update and returns the saved document. */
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

  /**
   * Conditionally reserves a daily (or bumper) claim before inventory grant.
   * Returns null if another concurrent claim already won the race.
   */
  async tryReserveClaim(
    id: string,
    options: { isBumper: boolean; day: number; claimedAt: Date },
  ) {
    const updated = options.isBumper
      ? await this.rewardProgressRepo.tryReserveBumperClaim(
          id,
          options.claimedAt,
        )
      : await this.rewardProgressRepo.tryReserveDayClaim(
          id,
          options.day,
          options.claimedAt,
        );

    if (updated) {
      await this.writeThroughProgress(updated);
    }

    return updated;
  }

  /** Compensates a reserved claim when inventory grant fails. */
  async releaseClaim(id: string, options: { isBumper: boolean; day: number }) {
    const updated = options.isBumper
      ? await this.rewardProgressRepo.releaseBumperClaim(id)
      : await this.rewardProgressRepo.releaseDayClaim(id, options.day);

    if (updated) {
      await this.writeThroughProgress(updated);
    }

    return updated;
  }

  /** Removes document(s) and related cache entries. */
  async deleteById(id: string) {
    try {
      const deleted = await this.rewardProgressRepo.delete(id);

      await this.deleteProgressCaches(id, String(deleted.userId));

      const userLang = await this.gameSettingService.getUserLang(
        String(deleted.userId),
      );

      return {
        message: this.localService.translateByI18(
          'common.RewardProgressDeletedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes document(s) and related cache entries. */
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
      // Account purge: calendar claims and boosts too (ledger rows stay).
      await Promise.all([
        this.dailyClaims.deleteByUserId(user_id),
        this.lxpBoosts.deleteByUserId(user_id),
      ]);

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

      const todayRiyadh = getRiyadhCalendarDayUtc();

      const CurrentTime = dayjs()
        .tz(DAILY_REWARD_TZ)
        .add(1, 'minute')
        .utc()
        .toDate();

      console.log('Time right now in Riyadh: ', CurrentTime);
      console.log('Time right now in Server: ', new Date(Date.now()));

      // getActiveCycle renews expired cycles (next cycle or reuse with rolled dates)
      const activeRewardCycle = await this.dailyRewardService.getActiveCycle(
        Language.ENGLISH,
      );

      console.log(
        'Active cycle after ensure:',
        activeRewardCycle.data._id,
        activeRewardCycle.data.startDate,
        activeRewardCycle.data.endDate,
      );

      //reset all user daily-reward-progress
      const getAllUserRewardProgress = await this.rewardProgressRepo.findAll();

      if (getAllUserRewardProgress && !getAllUserRewardProgress.length) {
        return;
      }

      const currentDay = resolveCurrentDayInCycle(
        activeRewardCycle.data.rewards,
      );

      console.log('currentDay: ', currentDay, 'todayRiyadh: ', todayRiyadh);

      if (currentDay < 1) {
        console.error(
          '[resetAllUserDailyReward] No reward date matches today in Asia/Riyadh — skipping user updates',
          {
            todayRiyadh,
            cycleId: activeRewardCycle.data._id,
          },
        );
        return;
      }

      await Promise.all(
        getAllUserRewardProgress.map(async (doc) => {
          // Reset daily reward
          const updatedData: UpdateRewardProgressDto = {
            currentDay,
            claimStateMask: doc.claimStateMask,
            bumperRewardClaimed: doc.bumperRewardClaimed,
          };

          if (currentDay === 1) {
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

  /** SET-14 data export hook (Legal Rule 2): this Captain's calendar claims. */
  exportDailyClaims(userId: string): Promise<unknown[]> {
    return this.dailyClaims.findForExport(userId);
  }
}
