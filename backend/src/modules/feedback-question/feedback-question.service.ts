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
import {
  CreateFeedbackQuestionDto,
  UpdateFeedbackQuestionDto,
} from './dto/createFeedbackQue.dto';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly feedbackQuestionRepo: FeedbackQuetionRepository,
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

  async findAll(limit: number = 10, page: number = 0, all: boolean = false) {
    try {
      const findQuestion = await this.feedbackQuestionRepo.findAll(
        limit,
        page,
        all,
      );

      // console.log('findQuestion', findQuestion);

      if (!findQuestion || findQuestion.total <= 0) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        const data: FeedbackQueDoc[] = findQuestion.data.map((que) => ({
          id: que.id,
          question: que.question,
          isActive: que.isActive,
          createdAt: que.createdAt,
          updatedAt: que.updatedAt,
        }));

        return {
          data,
          total: findQuestion.total,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
