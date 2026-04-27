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

  // async findAll(limit: number = 10, page: number = 0, all: boolean = false) {
  //   try {
  //     if (all) {
  //       //Get data from redis if exist
  //       const getDataFromRedis = await this.redis.get(`feedbackQueData:all`);

  //       if (getDataFromRedis) {
  //         // console.log('From redis');
  //         const data: FeedbackQueDoc[] = JSON.parse(getDataFromRedis);

  //         return { data, total: data.length, page, limit };
  //       }
  //     }

  //     const findQuestion = await this.feedbackQuestionRepo.findAll(
  //       limit,
  //       page,
  //       all,
  //     );

  //     // console.log('findQuestion', findQuestion);

  //     if (!findQuestion || findQuestion.total <= 0) {
  //       return {
  //         data: [],
  //         total: 0,
  //         page,
  //         limit,
  //       };
  //     } else {
  //       const data: FeedbackQueDoc[] = findQuestion.data.map((que) => ({
  //         id: que.id,
  //         question: que.question,
  //         question_type: que.question_type,
  //         options: que.options,
  //         isActive: que.isActive,
  //         createdAt: que.createdAt,
  //         updatedAt: que.updatedAt,
  //       }));

  //       //Store data in redis for 4 hr
  //       await this.redis.set(
  //         `feedbackQueData:all`,
  //         JSON.stringify(data),
  //         'EX',
  //         4 * 60 * 60,
  //       );

  //       return {
  //         data,
  //         total: findQuestion.total,
  //         page,
  //         limit,
  //       };
  //     }
  //   } catch (error) {
  //     console.log(error);
  //     throw error;
  //   }
  // }

  // User side api
  async findAll(
    limit: number = 10,
    page: number = 0,
    fulldoc: boolean = false,
  ) {
    try {
      let findQuestion: any;

      if (fulldoc) {
        findQuestion = await this.feedbackQuestionRepo.findAll(
          limit,
          page,
          false,
        );
      } else {
        findQuestion = await this.feedbackQuestionRepo.findAll(10, 1, true);
      }

      // console.log('findQuestion', findQuestion);

      if (!findQuestion || findQuestion.total <= 0) {
        return {
          data: [],
        };
      } else {
        if (fulldoc) {
          const data: FeedbackQueDoc[] = findQuestion.data.map((que) => ({
            id: que.id,
            question: que.question,
            question_type: que.question_type,
            options: que.options,
            isActive: que.isActive,
            createdAt: que.createdAt,
            updatedAt: que.updatedAt,
          }));

          return {
            data,
          };
        } else {
          const data: FeedbackQueDoc[] = findQuestion.data.map((que) => ({
            id: que.id,
            question: que.question,
            question_type: que.question_type,
            options: que.options,
          }));

          return {
            data,
          };
        }
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 1) {
    try {
      const findQuestion = await this.feedbackQuestionRepo.search(
        text,
        limit,
        page,
      );

      if (!findQuestion || findQuestion.total <= 0) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        const data = findQuestion.data.map((que) => ({
          id: que.id,
          question: que.question,
          question_type: que.question_type,
          options: que.options,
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

  async create(CreateFeedbackQuestionDto: CreateFeedbackQuestionDto) {
    try {
      console.log('CreateFeedbackQuestionDto: ', CreateFeedbackQuestionDto);

      const findQuestion = await this.feedbackQuestionRepo.findByQuestion(
        CreateFeedbackQuestionDto.question,
      );

      if (findQuestion) {
        throw new BadRequestException('Question already exist!');
      }

      CreateFeedbackQuestionDto.isActive = true;

      await this.feedbackQuestionRepo.create(CreateFeedbackQuestionDto);

      //remove data in redis
      await this.redis.del(`feedbackQueData:all`);

      return {
        message: 'Feedback Question created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateFeedbackQuestionDto: UpdateFeedbackQuestionDto,
  ) {
    console.log('updateFeedbackQuestionDto: ', updateFeedbackQuestionDto);

    try {
      const findQuestion = await this.findById(id);

      if (updateFeedbackQuestionDto.question) {
        const findDoc = await this.feedbackQuestionRepo.findByQuestion(
          updateFeedbackQuestionDto.question,
        );

        if (findDoc && findDoc.id !== findQuestion.data.id) {
          throw new BadRequestException('Feedback question already exist!');
        }
      }

      await this.feedbackQuestionRepo.update(id, updateFeedbackQuestionDto);

      //remove data in redis
      await this.redis.del(`feedbackQueData:all`);
      await this.redis.del(`feedbackQueData:${findQuestion.data.id}`);

      return {
        message: 'Feedback question updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findQuestion = await this.findById(id);

      await this.feedbackQuestionRepo.delete(id);

      //remove data in redis
      await this.redis.del(`feedbackQueData:all`);
      await this.redis.del(`feedbackQueData:${findQuestion.data.id}`);

      return {
        message: 'Feedback question deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
