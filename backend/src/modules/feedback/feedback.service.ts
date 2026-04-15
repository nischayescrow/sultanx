import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackRepository } from './repositories/feedback.repository';
import { FeedbackDocType } from './types/feedback.type';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { UpdateFeedbackDto } from './dto/create-feedback.dto';
import { isObjectIdOrHexString, Types } from 'mongoose';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { FeedbackQuetionRepository } from './repositories/feedback-question.repository';

@Injectable()
export class FeedbackService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly feedbackRepo: FeedbackRepository,
    private readonly feedbackQueRepo: FeedbackQuetionRepository,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`feedBackData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findFeedback = await this.feedbackRepo.findById(id);

      // console.log('findById', findFeedback);

      if (!findFeedback) {
        throw new NotFoundException('Feedback do not found!');
      }

      const data: FeedbackDocType = {
        id: findFeedback.id,
        user_id: findFeedback.user_id,
        rating: findFeedback.rating,
        description: findFeedback.description,
        createdAt: findFeedback.createdAt,
        updatedAt: findFeedback.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `feedBackData:${findFeedback.id}`,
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

  async findByUserId(user_id: string) {
    try {
      let data: FeedbackDocType[] = [];

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `feedBackData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findFeedback = await this.feedbackRepo.findByUserId(user_id);

      // console.log('findById', findFeedback);

      if (!findFeedback || findFeedback.length <= 0) {
        data = [];
      } else {
        data = findFeedback.map((fb) => ({
          id: fb.id,
          user_id: fb.user_id,
          rating: fb.rating,
          description: fb.description,
          createdAt: fb.createdAt,
          updatedAt: fb.updatedAt,
        }));

        //Store data in redis for 4 hr
        await this.redis.set(
          `feedBackData:user:${user_id}`,
          JSON.stringify(data),
          'EX',
          4 * 60 * 60,
        );
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(user_id: string, createFeedbackDto: CreateFeedbackDto) {
    try {
      const questions = createFeedbackDto.questions
        ? Object.keys(createFeedbackDto.questions)
        : [];

      if (questions.length > 0) {
        questions.map(async (que) => {
          const findQuestion = await this.feedbackQueRepo.findById(que);

          if (!findQuestion) {
            throw new BadRequestException('Invalid question Id!');
          }
        });
      }

      await this.feedbackRepo.create({
        ...createFeedbackDto,
        user_id: new Types.ObjectId(user_id),
      });

      return {
        message: 'Feedback created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateFeedbackDto: UpdateFeedbackDto) {
    try {
      const findFeedBack = await this.findById(id);

      await this.feedbackRepo.update(id, updateFeedbackDto);

      // remove data from redis
      await this.redis.del(`feedBackData:${findFeedBack.data.id}`);

      await this.redis.del(`feedBackData:user:${findFeedBack.data.user_id}`);

      return {
        message: 'Feedback updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findFeedBack = await this.findById(id);

      await this.feedbackRepo.delete(id);

      // remove data from redis
      await this.redis.del(`feedBackData:${findFeedBack.data.id}`);

      await this.redis.del(`feedBackData:user:${findFeedBack.data.user_id}`);

      return {
        message: 'Feedback deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getAllQuestions() {
    try {
      const findQuestion = await this.feedbackQueRepo.findAll();

      // console.log('findQuestion', findQuestion);

      if (
        !findQuestion ||
        !findQuestion.data ||
        findQuestion.data.length <= 0
      ) {
        return {
          data: [],
        };
      } else {
        const data = findQuestion.data.map((que) => ({
          id: que.id,
          question: que.question,
        }));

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
