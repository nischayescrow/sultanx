import { Injectable, NotFoundException } from '@nestjs/common';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';
import { FeedbackQueDoc, FeedbackQueResDoc } from './types/feedbackQue.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { FeedbackQuestion } from './schemas/feedbackQue.schema';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    private readonly feedbackQuestionRepo: FeedbackQuetionRepository,
    private readonly gameSettService: GameSettingService,
    private readonly redisService: RedisService,
    private readonly localeService: LocalizationService,
  ) {}

  /** Loads one active feedback question, optionally from Redis when unprojected. */
  async findById(id: string, projection?: MongoProjection) {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `feedbackQueData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<FeedbackQuestion> =
            JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findQuestion = await this.feedbackQuestionRepo.findById(
        id,
        true,
        projection,
      );

      // console.log('findById', findConfig);

      if (!findQuestion) {
        console.log('Feedback Question do not found!', id);
        throw new NotFoundException('Feedback Question do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`feedbackQueData:${id}`, findQuestion);
      }

      return {
        data: findQuestion,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Returns all active questions with text and options translated for the user's language. */
  async findAll(user_id: string) {
    try {
      const userLang = await this.gameSettService.getUserLang(user_id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `feedbackQueData:all:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        let cached: FeedbackQueDoc[] = JSON.parse(getDataFromRedis);

        return {
          data: cached,
        };
      }

      const findQuestion = await this.feedbackQuestionRepo.findAll(
        undefined,
        undefined,
        false,
      );

      // console.log('findQuestion', findQuestion);

      if (!findQuestion || findQuestion.total <= 0) {
        return {
          data: [],
        };
      } else {
        const data: FeedbackQueResDoc[] = await Promise.all(
          findQuestion.data.map((que) => {
            let Options: Record<number, string> = {};

            if (que.options) {
              Object.entries(que.options).map(async ([key, value]) => {
                Options[parseInt(key)] = this.localeService.translate(
                  value,
                  userLang,
                );
              });
            }

            const queData = {
              id: String(que._id),
              question: this.localeService.translate(que.question, userLang),
              question_type: que.questionType,
            };

            return que.options
              ? {
                  ...queData,
                  options: Options,
                }
              : queData;
          }),
        );

        //Store data in redis for 4 hr
        await this.redisService.set(
          `feedbackQueData:all:lang:${userLang}`,
          data,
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
