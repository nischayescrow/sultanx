import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackRepository } from './repositories/feedback.repository';
import { FeedbackDocType, QuestionsType } from './types/feedback.type';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { UpdateFeedbackDto } from './dto/create-feedback.dto';
import { Types } from 'mongoose';
import { FeedbackQuestionService } from '../feedback-question/feedback-question.service';
import { FeedabackQuestionTypes } from '../feedback-question/schemas/feedbackQue.schema';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Feedback } from './schemas/feedback.schema';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class FeedbackService {
  constructor(
    private readonly feedbackRepo: FeedbackRepository,
    private readonly feedbackQuestionService: FeedbackQuestionService,
    private readonly redisService: RedisService,
  ) {}

  async create(userId: string, createFeedbackDto: CreateFeedbackDto) {
    try {
      const questions = createFeedbackDto.questions
        ? Object.keys(createFeedbackDto.questions)
        : [];

      if (questions.length > 0) {
        questions.map(async (que) => {
          const findQuestion = await this.feedbackQuestionService.findById(que);

          if (!findQuestion) {
            throw new BadRequestException('Invalid question Id!');
          }
        });
      }

      await this.feedbackRepo.create({
        ...createFeedbackDto,
        userId: new Types.ObjectId(userId),
      });

      //Remove data in redis
      await this.redisService.del(`userFeedbackData:user:${userId}`);

      return {
        message: 'Feedback created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const findFeedBack = await this.feedbackRepo.findByUserId(user_id, {
        _id: 1,
      });

      if (!findFeedBack || findFeedBack.length < 1) {
        return;
      }

      await Promise.all(
        findFeedBack.map(async (fb) => {
          await this.feedbackRepo.delete(String(fb._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
