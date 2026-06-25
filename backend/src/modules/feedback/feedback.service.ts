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

  async findById(id: string, projection?: MongoProjection) {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `userFeedbackData:${id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: FeedbackDocType = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findFeedback = await this.feedbackRepo.findById(id, projection);

      let questions: QuestionsType[] = [];

      if (Object.keys(findFeedback.questions).length > 0) {
        for (let q in findFeedback.questions) {
          const findQuestion = await this.feedbackQuestionService.findById(q);

          if (
            findQuestion.data.questionType !== FeedabackQuestionTypes.STRING
          ) {
            let answers: string[] = [];
            findFeedback.questions[q].split(',').map((opt) => {
              if (findQuestion.data.options) {
                answers.push(findQuestion.data.options[opt]);
              }
            });

            questions.push({
              question_id: q,
              question: findQuestion.data.question.en,
              answer: answers.join(','),
            });
          } else {
            questions.push({
              question_id: q,
              question: findQuestion.data.question.en,
              answer: findFeedback.questions[q],
            });
          }
        }
      }

      const { questions: userQue, ...rest } = findFeedback;

      const data: FeedbackDocType = {
        _id: findFeedback._id,
        userId: findFeedback.userId,
        rating: findFeedback.rating,
        description: findFeedback.description,
        questions,
        createdAt: findFeedback.createdAt,
        updatedAt: findFeedback.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`userFeedbackData:${id}`, data);

      return {
        data: removeUndefined<FeedbackDocType>(data),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, projection?: MongoProjection) {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `userFeedbackData:user:${user_id}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: FeedbackDocType[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      let data: FeedbackDocType[] = [];

      const findFeedback = await this.feedbackRepo.findByUserId(
        user_id,
        projection,
      );

      // console.log('findById', findFeedback);

      if (!findFeedback || findFeedback.length <= 0) {
        data = [];
      } else {
        data = await Promise.all(
          findFeedback.map(async (fb) => {
            let questions: QuestionsType[] = [];

            if (Object.keys(fb.questions).length > 0) {
              for (let q in fb.questions) {
                const findQuestion =
                  await this.feedbackQuestionService.findById(q);

                if (
                  findQuestion.data.questionType !==
                  FeedabackQuestionTypes.STRING
                ) {
                  let answers: string[] = [];
                  fb.questions[q].split(',').map((opt) => {
                    if (findQuestion.data.options) {
                      answers.push(findQuestion.data.options[opt]);
                    }
                  });

                  questions.push({
                    question_id: q,
                    question: findQuestion.data.question.en,
                    answer: answers.join(','),
                  });
                } else {
                  questions.push({
                    question_id: q,
                    question: findQuestion.data.question.en,
                    answer: fb.questions[q],
                  });
                }
              }
            }

            return {
              _id: fb._id,
              userId: fb.userId,
              rating: fb.rating,
              description: fb.description,
              questions,
              createdAt: fb.createdAt,
              updatedAt: fb.updatedAt,
            };
          }),
        );
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`userFeedbackData:user:${user_id}`, data);
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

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

  async updateById(id: string, updateFeedbackDto: UpdateFeedbackDto) {
    try {
      const findFeedBack = await this.findById(id, { _id: 1, userId: 1 });

      await this.feedbackRepo.update(id, updateFeedbackDto);

      //Remove data in redis
      await this.redisService.del(`userFeedbackData:${findFeedBack.data._id}`);
      await this.redisService.del(
        `userFeedbackData:user:${findFeedBack.data.userId}`,
      );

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
      const findFeedBack = await this.findById(id, { _id: 1, userId: 1 });

      await this.feedbackRepo.delete(id);

      //Remove data in redis
      await this.redisService.del(`userFeedbackData:${findFeedBack.data._id}`);
      await this.redisService.del(
        `userFeedbackData:user:${findFeedBack.data.userId}`,
      );

      return {
        message: 'Feedback deleted successfully',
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
          await this.deleteById(String(fb._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
