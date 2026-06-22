import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DailyRewardRepository } from './repository/daily-reward.repository';
import {
  BumperReward,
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
import { RewardService } from '../gameData/gameData.service';
import { LocalizedText } from '../localization/schema/localizedText.schema';

@Injectable()
export class DailyRewardService {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly rewardService: RewardService,
  ) {}

  // <====================== Daily rewards ======================>
  async findById(id: string) {
    try {
      const TODAY = new Date();
      TODAY.setUTCHours(0, 0, 0, 0);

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

      let rewards: RewardDay[] = [];

      for (let i = 0; i < findDoc.rewards.length; i += 6) {
        if (
          TODAY.getTime() >= new Date(findDoc.rewards[i].date).getTime() &&
          TODAY.getTime() <= new Date(findDoc.rewards[i + 6].date).getTime()
        ) {
          rewards = findDoc.rewards.slice(i, i + 7);
          break;
        }
      }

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

  async findByIdFullDoc(id: string) {
    try {
      const findDoc = await this.dailyRewardRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Daily reward cycle do not found!');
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

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getActiveCycle(lang: Language) {
    try {
      const TODAY = new Date();
      TODAY.setUTCHours(0, 0, 0, 0);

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

      let rewards: RewardDay[] = [];

      for (let i = 0; i < findDoc.rewards.length; i += 6) {
        if (
          TODAY.getTime() >= new Date(findDoc.rewards[i].date).getTime() &&
          TODAY.getTime() <= new Date(findDoc.rewards[i + 6].date).getTime()
        ) {
          rewards = findDoc.rewards.slice(i, i + 7);
          break;
        }
      }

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
              rwd.reward_amt_text,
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

  async getNextCycle() {
    try {
      const findDoc = await this.dailyRewardRepo.findAll();
      const currentCycle = findDoc.filter((cyc) => cyc.isActive === true);

      const nextCycles = findDoc.filter(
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
              reward_ids: findDoc.rewards[inx].reward_ids.map((rid) =>
                String(rid),
              ),
              reward_title_text: findDoc.rewards[inx].reward_title_text,
              reward_amt_text: findDoc.rewards[inx].reward_amt_text,
            };

            if (
              findDoc.rewards[inx].bumper_reward &&
              findDoc.rewards[inx].bumper_reward.bumper_reward_ids
            ) {
              rewardDay.bumper_reward = {
                bmp_amt_text: findDoc.rewards[inx].bumper_reward.bmp_amt_text,
                bmp_title_text:
                  findDoc.rewards[inx].bumper_reward.bmp_title_text,
                bumper_reward_ids:
                  findDoc.rewards[inx].bumper_reward.bumper_reward_ids,
              };
            }

            return rewardDay;
          }),
        );
      }

      // console.log('updateDailyRewardDto: ', updateDailyRewardDto);

      await this.dailyRewardRepo.update(id, payload);

      //remove data from redis
      await this.redisService.delPattern('dailyRewardData:*');
      await this.redisService.delPattern('getDailyReward:user:*');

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
