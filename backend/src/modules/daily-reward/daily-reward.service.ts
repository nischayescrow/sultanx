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
import {
  CreateDailyRewardPayloadDto,
  DailRewardDocResType,
  RewardDayPayloadType,
  RewardDayResType,
  RewardDoc,
} from './types/daily-reward.type';
import { FormateDate, GetUTCDate } from '@/utils/helperFunctions';
import { RewardService } from '../reward/reward.service';
import { DailyRewardDocument, RewardDay } from './schemas/daily-reward.schema';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class DailyRewardService {
  constructor(
    private readonly dailyRewardRepo: DailyRewardRepository,
    private readonly rewardService: RewardService,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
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

      let data: DailRewardDocResType[] = [];

      findDocs.data.map((doc) => {
        data.push({
          id: doc.id,
          isActive: doc.isActive,
          startDate: doc.startDate,
          endDate: doc.endDate,
          displayName: doc.displayName,
          rewards: doc.rewards.map((rwd) => {
            const resData: RewardDayResType = {
              date: rwd.date,
              reward_ids: rwd.reward_ids.map((rid) => String(rid)),
              reward_title_text: rwd.reward_title_text.en,
              reward_amt_text: rwd.reward_title_text.en,
            };

            if (rwd.bumper_reward && rwd.bumper_reward.bumper_reward_ids) {
              resData.bumper_reward = {
                bmp_amt_text: rwd.bumper_reward.bmp_amt_text.en,
                bmp_title_text: rwd.bumper_reward.bmp_title_text.en,
                bumper_reward_ids: rwd.bumper_reward.bumper_reward_ids.map(
                  (rid) => String(rid),
                ),
              };
            }

            return resData;
          }),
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

      let data: DailRewardDocResType[] = [];

      findDocs.data.map((doc) => {
        data.push({
          id: doc.id,
          isActive: doc.isActive,
          startDate: doc.startDate,
          endDate: doc.endDate,
          displayName: doc.displayName,
          rewards: doc.rewards.map((rwd) => {
            const resData: RewardDayResType = {
              date: rwd.date,
              reward_ids: rwd.reward_ids.map((rid) => String(rid)),
              reward_title_text: rwd.reward_title_text.en,
              reward_amt_text: rwd.reward_title_text.en,
            };

            if (rwd.bumper_reward && rwd.bumper_reward.bumper_reward_ids) {
              resData.bumper_reward = {
                bmp_amt_text: rwd.bumper_reward.bmp_amt_text.en,
                bmp_title_text: rwd.bumper_reward.bmp_title_text.en,
                bumper_reward_ids: rwd.bumper_reward.bumper_reward_ids.map(
                  (rid) => String(rid),
                ),
              };
            }

            return resData;
          }),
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

  async rewardAmtStrIntoArabic(input: string): Promise<string> {
    console.log('inputString: ', input, input.includes(','));

    let amountStringAr: string[] = [];

    if (input.includes(',')) {
      const strArr: string[] = input.split(',');

      await Promise.all(
        strArr.map(async (str) => {
          const translated = await this.localService.translateText(
            str,
            Language.ARABIC,
          );

          console.log('str: ', str, 'translated: ', translated);

          amountStringAr.push(translated);
        }),
      );

      console.log('amountStringAr: ', amountStringAr);

      return amountStringAr.join(',');
    } else {
      return await this.localService.translateText(input, Language.ARABIC);
    }
  }

  async create(createDailyRewardDto: CreateDailyRewardDto) {
    try {
      const findCycle = await this.dailyRewardRepo.findByDisplayName(
        createDailyRewardDto.displayName,
      );

      if (findCycle) {
        throw new BadRequestException(
          'Reward Cycle with given name already exist!',
        );
      }

      const payload: CreateDailyRewardPayloadDto = {
        displayName: createDailyRewardDto.displayName,
        startDate: createDailyRewardDto.startDate,
        endDate: createDailyRewardDto.endDate,
        rewards: await Promise.all(
          createDailyRewardDto.rewards.map(async (rwd) => {
            const rewardDay: RewardDayPayloadType = {
              date: GetUTCDate(rwd.date),
              reward_ids: await Promise.all(
                rwd.reward_ids.map(async (rid) => {
                  await this.rewardService.findById(rid);
                  return rid;
                }),
              ),
              reward_title_text: {
                en: rwd.reward_title_text,
                ar: await this.localService.translateText(
                  rwd.reward_title_text,
                  Language.ARABIC,
                ),
              },
              reward_amt_text: {
                en: rwd.reward_amt_text,
                ar: await this.rewardAmtStrIntoArabic(rwd.reward_amt_text),
              },
            };

            if (rwd.bumper_reward && rwd.bumper_reward.bumper_reward_ids) {
              rewardDay.bumper_reward = {
                bmp_amt_text: {
                  en: rwd.bumper_reward.bmp_amt_text,
                  ar: await this.rewardAmtStrIntoArabic(
                    rwd.bumper_reward.bmp_amt_text,
                  ),
                },
                bmp_title_text: {
                  en: rwd.bumper_reward.bmp_title_text,
                  ar: await this.localService.translateText(
                    rwd.bumper_reward.bmp_title_text,
                    Language.ARABIC,
                  ),
                },
                bumper_reward_ids: await Promise.all(
                  rwd.bumper_reward.bumper_reward_ids.map(async (rid) => {
                    await this.rewardService.findById(rid);
                    return rid;
                  }),
                ),
              };
            }

            return rewardDay;
          }),
        ),
        isActive: createDailyRewardDto.isActive ?? false,
      };

      // console.log('createDailyRewardDto-modified: ', createDailyRewardDto);

      const createdCycle = await this.dailyRewardRepo.create(payload);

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

  async updateById(id: string, updateDailyRewardDto: UpdateDailyRewardDto) {
    try {
      const findDoc = await this.findById(id);

      if (!findDoc || !findDoc.data) {
        throw new NotFoundException('Daily reward do not found!');
      }

      const payload: Partial<CreateDailyRewardPayloadDto> = {};

      if (updateDailyRewardDto.isActive === true) {
        await this.dailyRewardRepo.deactiveOthers(id);
      }
      payload.isActive = updateDailyRewardDto.isActive;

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

        payload.displayName = updateDailyRewardDto.displayName;
      }

      if (updateDailyRewardDto.startDate) {
        payload.startDate = updateDailyRewardDto.startDate;
      }

      if (updateDailyRewardDto.endDate) {
        payload.endDate = updateDailyRewardDto.endDate;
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

      if (updateDailyRewardDto.rewards) {
        payload.rewards = await Promise.all(
          updateDailyRewardDto.rewards.map(async (rwd) => {
            try {
              let amountStringAr: string[] = [];

              if (rwd.reward_amt_text.includes(',')) {
                const strArr: string[] = rwd.reward_amt_text.split('.');

                for (let str of strArr) {
                  amountStringAr.push(
                    await this.localService.translateText(str, Language.ARABIC),
                  );
                }

                console.log('amountStringAr: ', amountStringAr);
              }

              const rewardDay: RewardDayPayloadType = {
                date: GetUTCDate(rwd.date),
                reward_ids: await Promise.all(
                  rwd.reward_ids.map(async (rid) => {
                    await this.rewardService.findById(rid);

                    return rid;
                  }),
                ),
                reward_title_text: {
                  en: rwd.reward_title_text,
                  ar: await this.localService.translateText(
                    rwd.reward_title_text,
                    Language.ARABIC,
                  ),
                },
                reward_amt_text: {
                  en: rwd.reward_amt_text,
                  ar: await this.rewardAmtStrIntoArabic(rwd.reward_amt_text),
                },
              };

              if (rwd.bumper_reward && rwd.bumper_reward.bumper_reward_ids) {
                rewardDay.bumper_reward = {
                  bmp_amt_text: {
                    en: rwd.bumper_reward.bmp_amt_text,
                    ar: await this.rewardAmtStrIntoArabic(
                      rwd.bumper_reward.bmp_amt_text,
                    ),
                  },
                  bmp_title_text: {
                    en: rwd.bumper_reward.bmp_title_text,
                    ar: await this.localService.translateText(
                      rwd.bumper_reward.bmp_title_text,
                      Language.ARABIC,
                    ),
                  },
                  bumper_reward_ids: await Promise.all(
                    rwd.bumper_reward.bumper_reward_ids.map(async (rid) => {
                      await this.rewardService.findById(rid);
                      return rid;
                    }),
                  ),
                };
              }

              return rewardDay;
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
