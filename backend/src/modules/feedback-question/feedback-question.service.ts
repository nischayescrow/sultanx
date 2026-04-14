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
        const data = findQuestion.data.map((que) => ({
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
      const findQuestion = await this.feedbackQuestionRepo.findByQuestion(
        CreateFeedbackQuestionDto.question,
      );

      if (findQuestion) {
        throw new BadRequestException('Question already exist!');
      }

      CreateFeedbackQuestionDto.isActive = true;

      await this.feedbackQuestionRepo.create(CreateFeedbackQuestionDto);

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
      await this.findById(id);

      await this.feedbackQuestionRepo.delete(id);

      return {
        message: 'Feedback question deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
