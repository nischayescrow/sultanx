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
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import { FeedbackQuestionService } from '../feedback-question/feedback-question.service';
import { Types } from 'mongoose';
import { FeedabackQuestionTypes } from '../feedback-question/schemas/feedbackQue.schema';

@Injectable()
export class FeedbackService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly feedbackRepo: FeedbackRepository,
    private readonly feedbackQuestionService: FeedbackQuestionService,
  ) {}

  async findById(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`userFeedbackData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: FeedbackDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findFeedback = await this.feedbackRepo.findById(id);

      // console.log('findById', findFeedback);

      if (!findFeedback) {
        throw new NotFoundException('Feedback do not found!');
      }

      let questions: QuestionsType[] = [];

      if (Object.keys(findFeedback.questions).length > 0) {
        for (let q in findFeedback.questions) {
          const findQuestion = await this.feedbackQuestionService.findById(q);

          if (
            findQuestion.data.question_type !== FeedabackQuestionTypes.STRING
          ) {
            let answers: string[] = [];
            findFeedback.questions[q].split(',').map((opt) => {
              answers.push(findQuestion.data.options[opt]);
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

      const data: FeedbackDocType = {
        id: findFeedback.id,
        user_id: String(findFeedback.user_id),
        rating: findFeedback.rating,
        description: findFeedback.description,
        questions,
        createdAt: findFeedback.createdAt,
        updatedAt: findFeedback.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redis.set(
        `userFeedbackData:${id}`,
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
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `userFeedbackData:user:${user_id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: FeedbackDocType[] = JSON.parse(getDataFromRedis);

        return { data };
      }

      let data: FeedbackDocType[] = [];

      const findFeedback = await this.feedbackRepo.findByUserId(user_id);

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
                  findQuestion.data.question_type !==
                  FeedabackQuestionTypes.STRING
                ) {
                  let answers: string[] = [];
                  fb.questions[q].split(',').map((opt) => {
                    answers.push(findQuestion.data.options[opt]);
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
              id: fb.id,
              user_id: String(fb.user_id),
              rating: fb.rating,
              description: fb.description,
              questions,
              createdAt: fb.createdAt,
              updatedAt: fb.updatedAt,
            };
          }),
        );
      }

      //Store data in redis for 4 hr
      await this.redis.set(
        `userFeedbackData:user:${user_id}`,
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

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findFeedback = await this.feedbackRepo.findAll(limit, page);

      let data: FeedbackDocType[] = [];

      // console.log('findQuestion', findQuestion);
      if (
        !findFeedback ||
        !findFeedback.data ||
        findFeedback.data.length <= 0
      ) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        data = await Promise.all(
          findFeedback.data.map(async (fb) => {
            let questions: QuestionsType[] = [];

            if (Object.keys(fb.questions).length > 0) {
              for (let q in fb.questions) {
                const findQuestion =
                  await this.feedbackQuestionService.findById(q);

                if (
                  findQuestion.data.question_type !==
                  FeedabackQuestionTypes.STRING
                ) {
                  let answers: string[] = [];
                  fb.questions[q].split(',').map((opt) => {
                    answers.push(findQuestion.data.options[opt]);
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
              id: fb.id,
              user_id: String(fb.user_id),
              rating: fb.rating,
              description: fb.description,
              questions,
              createdAt: fb.createdAt,
              updatedAt: fb.updatedAt,
            };
          }),
        );

        return {
          data,
          total: findFeedback.total,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findFeedback = await this.feedbackRepo.search(text, limit, page);

      let data: FeedbackDocType[] = [];

      // console.log('findQuestion', findQuestion);
      if (
        !findFeedback ||
        !findFeedback.data ||
        findFeedback.data.length <= 0
      ) {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      } else {
        data = await Promise.all(
          findFeedback.data.map(async (fb) => {
            let questions: QuestionsType[] = [];

            if (Object.keys(fb.questions).length > 0) {
              for (let q in fb.questions) {
                const findQuestion =
                  await this.feedbackQuestionService.findById(q);

                if (
                  findQuestion.data.question_type !==
                  FeedabackQuestionTypes.STRING
                ) {
                  let answers: string[] = [];
                  fb.questions[q].split(',').map((opt) => {
                    answers.push(findQuestion.data.options[opt]);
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
              id: fb.id,
              user_id: String(fb.user_id),
              rating: fb.rating,
              description: fb.description,
              questions,
              createdAt: fb.createdAt,
              updatedAt: fb.updatedAt,
            };
          }),
        );

        return {
          data,
          total: findFeedback.total,
          page,
          limit,
        };
      }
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
          const findQuestion = await this.feedbackQuestionService.findById(que);

          if (!findQuestion) {
            throw new BadRequestException('Invalid question Id!');
          }
        });
      }

      await this.feedbackRepo.create({
        ...createFeedbackDto,
        user_id: new Types.ObjectId(user_id),
      });

      //Remove data in redis
      await this.redis.del(`userFeedbackData:user:${user_id}`);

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

      //Remove data in redis
      await this.redis.del(`userFeedbackData:${findFeedBack.data.id}`);
      await this.redis.del(
        `userFeedbackData:user:${findFeedBack.data.user_id}`,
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
      const findFeedBack = await this.findById(id);

      await this.feedbackRepo.delete(id);

      //Remove data in redis
      await this.redis.del(`userFeedbackData:${findFeedBack.data.id}`);
      await this.redis.del(
        `userFeedbackData:user:${findFeedBack.data.user_id}`,
      );

      return {
        message: 'Feedback deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
