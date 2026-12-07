import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import {
  BumperReward,
  DailyReward,
  DailyRewardDocument,
  RewardDay,
} from './schemas/daily-reward.schema';
import {
  BumperRewardResDoc,
  CreateDailyRewardPayloadDto,
  RewardDayPayloadType,
  RewardDayResDoc,
  RewardDoc,
  RewardResDoc,
} from './types/daily-reward.type';
import { GetUTCDate } from '@/utils/helperFunctions';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { UpdateDailyRewardDto } from './dto/create-dailyReward.dto';
import { GameDataService } from '../gameData/gameData.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { getRiyadhCalendarDayUtc } from './utils/daily-reward-date.util';

@Injectable()
export class DailyRewardService implements OnModuleInit {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly gameDataService: GameDataService,
  ) {}

  /** Bootstraps module data on Nest startup. */
  async onModuleInit() {
    try {
      await this.redisService.del(`dailyRewardData:currentCycle`);
      await this.getActiveCycle(Language.ENGLISH);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  // <====================== Daily rewards ======================>
  async findById(id: string, projection?: MongoProjection) {
    try {
      const todayRiyadh = getRiyadhCalendarDayUtc();

      let findDoc: MongoEntity<DailyReward> | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardData:${id}`,
      );

      if (getDataFromRedis && !projection) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.findById(id, projection);

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(`dailyRewardData:${id}`, findDoc);
        }
      }

      if (!findDoc) {
        console.log('Daily rewards do not found!', id);
        throw new NotFoundException('Daily rewards do not found!');
      }

      let rewards: RewardDay[] = [];

      for (let i = 0; i < findDoc.rewards.length; i += 7) {
        if (!findDoc.rewards[i + 6]) break;
        const weekStart = getRiyadhCalendarDayUtc(
          new Date(findDoc.rewards[i].date),
        );
        const weekEnd = getRiyadhCalendarDayUtc(
          new Date(findDoc.rewards[i + 6].date),
        );
        if (
          todayRiyadh.getTime() >= weekStart.getTime() &&
          todayRiyadh.getTime() <= weekEnd.getTime()
        ) {
          rewards = findDoc.rewards.slice(i, i + 7);
          break;
        }
      }

      const data: RewardDoc = {
        _id: String(findDoc._id),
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

  /** Loads a document by Mongo _id (throws or returns per repo). */
  async findByIdFullDoc(id: string, projection?: MongoProjection) {
    try {
      const findDoc = await this.dailyRewardRepo.findById(id, projection);

      if (!findDoc) {
        console.log('Daily reward cycle do not found!', id);
        throw new NotFoundException('Daily reward cycle do not found!');
      }

      const data: RewardDoc = {
        _id: String(findDoc._id),
        isActive: findDoc.isActive,
        startDate: findDoc.startDate,
        endDate: findDoc.endDate,
        displayName: findDoc.displayName,
        rewards: findDoc.rewards,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * When the active cycle's endDate is before today (Riyadh), activate the next
   * scheduled cycle if one exists; otherwise roll the current cycle's dates
   * forward by its length (repeating until today is covered) and reuse it.
   */
  async renewExpiredActiveCycle(
    expiredDoc: MongoEntity<DailyReward>,
  ): Promise<MongoEntity<DailyReward>> {
    const todayRiyadh = getRiyadhCalendarDayUtc();
    const nextCycle = await this.getNextCycle();

    if (nextCycle) {
      const nextId = String(
        (nextCycle as { _id?: unknown; id?: unknown })._id ??
          (nextCycle as { id?: unknown }).id,
      );
      console.log(
        '[DailyRewardService] Activating next daily reward cycle:',
        nextId,
      );
      await this.updateById(nextId, { isActive: true });
    } else {
      const noOfDays = expiredDoc.rewards?.length ?? 0;
      if (noOfDays < 1) {
        throw new BadRequestException(
          'Daily reward active cycle has no rewards to reuse!',
        );
      }

      const msPerDay = 24 * 60 * 60 * 1000;
      let cycleEnd = new Date(expiredDoc.endDate);
      cycleEnd.setUTCHours(0, 0, 0, 0);

      let newRewards: { date: Date }[] = [];

      // Advance full cycle lengths until the new endDate covers today (Riyadh)
      while (
        /** Get Riyadh Calendar Day Utc for API or internal callers. */
        getRiyadhCalendarDayUtc(cycleEnd).getTime() < todayRiyadh.getTime()
      ) {
        newRewards = [];
        let currDate = cycleEnd;
        for (let i = 0; i < noOfDays; i++) {
          currDate = new Date(currDate.getTime() + msPerDay);
          newRewards.push({ date: currDate });
        }
        cycleEnd = newRewards[newRewards.length - 1].date;
      }

      console.log(
        '[DailyRewardService] Reusing expired cycle with rolled dates',
        {
          cycleId: String(expiredDoc._id),
          startDate: newRewards[0].date,
          endDate: newRewards[newRewards.length - 1].date,
          noOfDays,
        },
      );

      await this.updateById(String(expiredDoc._id), {
        isActive: true,
        startDate: newRewards[0].date,
        endDate: newRewards[newRewards.length - 1].date,
        rewards: newRewards.map((doc) => ({ date: doc.date })),
      });
    }

    return (await this.dailyRewardRepo.getActiveOne()) as unknown as MongoEntity<DailyReward>;
  }

  /** Get Active Cycle for API or internal callers. */
  async getActiveCycle(lang: Language, projection?: MongoProjection) {
    try {
      const todayRiyadh = getRiyadhCalendarDayUtc();

      let findDoc: MongoEntity<DailyReward> | null = null;

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `dailyRewardData:currentCycle`,
      );

      if (getDataFromRedis && !projection) {
        findDoc = JSON.parse(getDataFromRedis);
      } else {
        findDoc = await this.dailyRewardRepo.getActiveOne();
      }

      if (!findDoc) {
        console.log('Daily reward active cycle do not found!');
        throw new NotFoundException('Daily reward active cycle do not found!');
      }

      // Expired check must use Riyadh calendar day of endDate (UTC-midnight rows)
      let renewGuard = 0;
      while (
        /** Get Riyadh Calendar Day Utc for API or internal callers. */
        getRiyadhCalendarDayUtc(new Date(findDoc.endDate)).getTime() <
          todayRiyadh.getTime() &&
        renewGuard < 5
      ) {
        renewGuard += 1;
        await this.redisService.del(`dailyRewardData:currentCycle`);
        findDoc = await this.renewExpiredActiveCycle(findDoc);
      }

      if (
        /** Get Riyadh Calendar Day Utc for API or internal callers. */
        getRiyadhCalendarDayUtc(new Date(findDoc.endDate)).getTime() <
        todayRiyadh.getTime()
      ) {
        throw new BadRequestException('Daily reward active cycle is expired!');
      }

      if (!projection) {
        await this.redisService.set(`dailyRewardData:currentCycle`, findDoc);
      }

      let rewards: RewardDay[] = [];

      for (let i = 0; i < findDoc.rewards.length; i += 7) {
        if (!findDoc.rewards[i + 6]) break;
        const weekStart = getRiyadhCalendarDayUtc(
          new Date(findDoc.rewards[i].date),
        );
        const weekEnd = getRiyadhCalendarDayUtc(
          new Date(findDoc.rewards[i + 6].date),
        );
        if (
          todayRiyadh.getTime() >= weekStart.getTime() &&
          todayRiyadh.getTime() <= weekEnd.getTime()
        ) {
          rewards = findDoc.rewards.slice(i, i + 7);
          break;
        }
      }

      if (rewards.length < 7) {
        throw new BadRequestException('No active daily reward cycle found!!');
      }

      const RewardDayDocs: RewardDayResDoc[] = await Promise.all(
        rewards.map(async (rwd) => {
          let rewardDoc: RewardDayResDoc = {
            date: rwd.date,
            reward_ids: rwd.rewardIds.map((rid) => String(rid)),
            reward_title_text: this.localService.translate(
              rwd.rewardTitleText,
              lang,
            ),
            reward_amt_text: this.localService.translate(
              rwd.rewardAmtText,
              lang,
            ),
          };

          if (rwd.bumperReward && rwd.bumperReward.bumperRewardIds) {
            rewardDoc.bumper_reward = {
              bumper_reward_ids: rwd.bumperReward.bumperRewardIds.map((bRid) =>
                String(bRid),
              ) as string[],
              bmp_title_text: this.localService.translate(
                rwd.bumperReward.bmpTitleText,
                lang,
              ),
              bmp_amt_text: this.localService.translate(
                rwd.bumperReward.bmpAmtText,
                lang,
              ),
            };
          }

          return rewardDoc;
        }),
      );

      // console.log('RewardDayDocs: ', RewardDayDocs);

      const data: RewardResDoc = {
        _id: String(findDoc._id),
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

  /** Get Next Cycle for API or internal callers. */
  async getNextCycle() {
    try {
      const findDocs = await this.dailyRewardRepo.findAll();
      const currentCycle = findDocs.filter((cyc) => cyc.isActive === true);

      if (!currentCycle.length) {
        return null;
      }

      const currentEnd = new Date(currentCycle[0].endDate).getTime();

      const nextCycles = findDocs.filter(
        (cyc) => new Date(cyc.startDate).getTime() > currentEnd,
      );

      if (nextCycles.length > 1) {
        let index = 0;
        let timeDiff =
          new Date(nextCycles[0].startDate).getTime() - currentEnd;

        nextCycles.forEach((cyc, inx) => {
          const diff = new Date(cyc.startDate).getTime() - currentEnd;
          if (diff < timeDiff) {
            timeDiff = diff;
            index = inx;
          }
        });

        return nextCycles[index];
      } else if (nextCycles.length === 1) {
        return nextCycles[0];
      } else {
        return null;
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Queries records by By Day. */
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

  /** Find Bumper Reward. */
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

  /** Applies a partial update and returns the saved document. */
  async updateById(id: string, updateDailyRewardDto: UpdateDailyRewardDto) {
    try {
      const findDoc = await this.findByIdFullDoc(id);

      if (!findDoc) {
        console.log('Daily reward cycle do not found!', id);
        throw new NotFoundException('Daily reward cycle do not found!');
      }

      //text
      const payload: Partial<CreateDailyRewardPayloadDto> = {};

      if (updateDailyRewardDto.isActive) {
        await this.dailyRewardRepo.deactiveOthers(id);
      }

      payload.isActive = updateDailyRewardDto.isActive;

      if (updateDailyRewardDto.startDate) {
        payload.startDate = updateDailyRewardDto.startDate;
      }

      if (updateDailyRewardDto.endDate) {
        payload.endDate = updateDailyRewardDto.endDate;
      }

      if (updateDailyRewardDto.rewards) {
        payload.rewards = await Promise.all(
          updateDailyRewardDto.rewards.map(async (rwd, inx) => {
            const rewardDay: RewardDayPayloadType = {
              date: GetUTCDate(rwd.date),
              rewardIds: findDoc.rewards[inx].rewardIds.map((rid) =>
                String(rid),
              ),
              rewardTitleText: findDoc.rewards[inx].rewardTitleText,
              rewardAmtText: findDoc.rewards[inx].rewardAmtText,
            };

            if (
              findDoc.rewards[inx].bumperReward &&
              findDoc.rewards[inx].bumperReward.bumperRewardIds
            ) {
              rewardDay.bumperReward = {
                bmpAmtText: findDoc.rewards[inx].bumperReward.bmpAmtText,
                bmpTitleText: findDoc.rewards[inx].bumperReward.bmpTitleText,
                bumperRewardIds:
                  findDoc.rewards[inx].bumperReward.bumperRewardIds,
              };
            }

            return rewardDay;
          }),
        );
      }

      await Promise.all([
        this.dailyRewardRepo.update(id, payload),
        this.redisService.delPattern('dailyRewardData:*'),
        this.redisService.delPattern('getDailyReward:user:*'),
      ]);

      return {
        status: true,
        message: this.localService.translateByI18(
          'common.DailyRewardUpdatedSuccessfully',
          Language.ENGLISH,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
