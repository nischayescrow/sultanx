import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { FeedbackQueDoc } from './types/feedbackQue.type';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly feedbackQuestionRepo: FeedbackQuetionRepository,
    private readonly gameSettService: GameSettingService,
    private readonly localeService: LocalizationService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`feedbackQueData:${id}`);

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
      await this.redis.set(
        `feedbackQueData:${id}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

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
      const getDataFromRedis = await this.redis.get(`feedbackQueData:all`);

      if (getDataFromRedis) {
        let data: FeedbackQueDoc[] = JSON.parse(getDataFromRedis);

        data = await Promise.all(
          data.map(async (que) => ({
            id: que.id ?? que._id,
            question: await this.localeService.translate(
              `feedbackQue.questions.${que.question}.question`,
              userLang,
            ),
            question_type: que.question_type,
            options: que.options
              ? await this.localeService.translate(
                  `feedbackQue.questions.${que.question}.options`,
                  userLang,
                )
              : undefined,
          })),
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
        await this.redis.set(
          `feedbackQueData:all`,
          JSON.stringify(findQuestion.data),
          'EX',
          4 * 60 * 60,
        );

        const data: FeedbackQueDoc[] = await Promise.all(
          findQuestion.data.map(async (que) => ({
            id: que.id ?? que._id,
            question: await this.localeService.translate(
              `feedbackQue.questions.${que.question}.question`,
              userLang,
            ),
            question_type: que.question_type,
            options: que.options
              ? await this.localeService.translate(
                  `feedbackQue.questions.${que.question}.options`,
                  userLang,
                )
              : undefined,
          })),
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
