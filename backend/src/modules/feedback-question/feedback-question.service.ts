import { Injectable, NotFoundException } from '@nestjs/common';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';
import { FeedbackQueDoc, FeedbackQueResDoc } from './types/feedbackQue.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    private readonly feedbackQuestionRepo: FeedbackQuetionRepository,
    private readonly gameSettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localeService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `feedbackQueData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: FeedbackQueDoc = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findQuestion = await this.feedbackQuestionRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findQuestion) {
        throw new NotFoundException('Feedback Question do not found!');
      }

      const data: FeedbackQueDoc = {
        id: findQuestion.id,
        question: findQuestion.question,
        question_type: findQuestion.question_type,
        options: findQuestion.options,
        isActive: findQuestion.isActive,
        createdAt: findQuestion.createdAt,
        updatedAt: findQuestion.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`feedbackQueData:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(user_id: string) {
    try {
      const userLang = await this.gameSettService.getUserLang(user_id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `feedbackQueData:all:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        let cached: FeedbackQueDoc[] = JSON.parse(getDataFromRedis);

        const data: FeedbackQueResDoc[] = await Promise.all(
          cached.map(async (que) => {
            let Options: Record<number, string> = {};

            if (que.options) {
              Object.entries(que.options).map(async ([key, value]) => {
                Options[parseInt(key)] = await this.localeService.translate(
                  value,
                  userLang,
                );
              });
            }

            const queData = {
              id: que.id ?? que._id,
              question: await this.localeService.translate(
                que.question,
                userLang,
              ),
              question_type: que.question_type,
            };

            return que.options
              ? {
                  ...queData,
                  options: Options,
                }
              : queData;
          }),
        );

        return {
          data,
        };
      }

      const findQuestion = await this.feedbackQuestionRepo.findAll(10, 1, true);

      // console.log('findQuestion', findQuestion);

      if (!findQuestion || findQuestion.total <= 0) {
        return {
          data: [],
        };
      } else {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `feedbackQueData:all:lang:${userLang}`,
          findQuestion.data,
        );

        const data: FeedbackQueResDoc[] = await Promise.all(
          findQuestion.data.map(async (que) => {
            let Options: Record<number, string> = {};

            if (que.options) {
              Object.entries(que.options).map(async ([key, value]) => {
                Options[parseInt(key)] = await this.localeService.translate(
                  value,
                  userLang,
                );
              });
            }

            const queData = {
              id: que.id ?? que._id,
              question: await this.localeService.translate(
                que.question,
                userLang,
              ),
              question_type: que.question_type,
            };

            return que.options
              ? {
                  ...queData,
                  options: Options,
                }
              : queData;
          }),
        );

        return {
          data,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
