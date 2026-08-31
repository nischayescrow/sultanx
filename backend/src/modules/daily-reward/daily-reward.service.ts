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

      for (let i = 0; i < findDoc.rewards.length; i += 6) {
        if (
          todayRiyadh.getTime() >= new Date(findDoc.rewards[i].date).getTime() &&
          todayRiyadh.getTime() <= new Date(findDoc.rewards[i + 6].date).getTime()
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

        if (!projection) {
          //Store data in redis for 4 hr
          await this.redisService.set(`dailyRewardData:currentCycle`, findDoc);
        }
      }

      if (!findDoc) {
        console.log('Daily reward active cycle do not found!');
        throw new NotFoundException('Daily reward active cycle do not found!');
      }

      if (new Date(findDoc.endDate).getTime() < todayRiyadh.getTime()) {
        throw new BadRequestException('Daily reward active cycle is expired!');
      }

      let rewards: RewardDay[] = [];

      for (let i = 0; i < findDoc.rewards.length; i += 7) {
        if (
          todayRiyadh.getTime() >= new Date(findDoc.rewards[i].date).getTime() &&
          todayRiyadh.getTime() <= new Date(findDoc.rewards[i + 6].date).getTime()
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
                rwd.bumperReward.bmpTitleText,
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

  async getNextCycle() {
    try {
      const findDocs = await this.dailyRewardRepo.findAll();
      const currentCycle = findDocs.filter((cyc) => cyc.isActive === true);

      const nextCycles = findDocs.filter(
        (cyc) => cyc.startDate.getTime() > currentCycle[0].endDate.getTime(),
      );

      if (nextCycles.length > 1) {
        let index = 0;
        let timeDiff =
          nextCycles[0].startDate.getTime() - currentCycle[0].endDate.getTime();

        nextCycles.map((cyc, inx) => {
          if (
            cyc.startDate.getTime() - currentCycle[0].endDate.getTime() <
            timeDiff
          ) {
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
        message: 'Daily reward updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
