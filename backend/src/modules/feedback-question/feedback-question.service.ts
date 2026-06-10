import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';
import { REDIS_CLIENT } from '../redis/redis.constant';
import Redis from 'ioredis';
import {
  FeedbackQueDoc,
  FeedbackQueLocalDoc,
  FeedbackQuePayload,
} from './types/feedbackQue.type';
import {
  CreateFeedbackQuestionDto,
  UpdateFeedbackQuestionDto,
} from './dto/createFeedbackQue.dto';
import { FeedbackQuestionDocument } from './schemas/feedbackQue.schema';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedTextType } from '../localization/types/localized.type';
import { FeedbackDocType } from '../feedback/types/feedback.type';

@Injectable()
export class FeedbackQuestionService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    private readonly feedbackQuestionRepo: FeedbackQuetionRepository,
    private readonly localService: LocalizationService,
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

  // User side api
  async findAll(
    limit: number = 10,
    page: number = 0,
    fulldoc: boolean = false,
  ) {
    try {
      let findQuestion: { data: FeedbackQuestionDocument[]; total: number } = {
        data: [],
        total: 0,
      };

      if (!fulldoc) {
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
          total: 0,
          page,
          limit,
        };
      } else {
        if (fulldoc) {
          const data: FeedbackQueLocalDoc[] = findQuestion.data.map(
            (que: FeedbackQueDoc) => {
              const options: Record<string, string> = {};

              const feedbackQueData: FeedbackQueLocalDoc = {
                id: que.id,
                question: que.question.en,
                question_type: que.question_type,
                isActive: que.isActive,
                createdAt: que.createdAt,
                updatedAt: que.updatedAt,
              };

              if (que.options) {
                Object.entries(que.options).map(([key, val]) => {
                  options[key] = val.en;
                });

                feedbackQueData.options = options;
              }

              return feedbackQueData;
            },
          );

          return {
            data,
          };
        } else {
          const data: FeedbackQueLocalDoc[] = findQuestion.data.map((que) => {
            const options: Record<string, string> = {};

            Object.entries(que.options).map(([key, val]) => {
              options[key] = val.en;
            });

            return {
              id: que.id,
              question: que.question.en,
              question_type: que.question_type,
              options,
            };
          });

          return {
            data,
            total: findQuestion.total,
            page,
            limit,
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
        const data: FeedbackQueLocalDoc[] = findQuestion.data.map((que) => {
          const options: Record<string, string> = {};

          Object.entries(que.options).map(([key, val]) => {
            options[key] = val.en;
          });

          return {
            id: que.id,
            question: que.question.en,
            question_type: que.question_type,
            options,
            isActive: que.isActive,
            createdAt: que.createdAt,
            updatedAt: que.updatedAt,
          };
        });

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

      const payload: FeedbackQuePayload = {
        isActive: CreateFeedbackQuestionDto.isActive ?? true,
        question: {
          en: CreateFeedbackQuestionDto.question,
          ar: await this.localService.translateText(
            CreateFeedbackQuestionDto.question,
            Language.ARABIC,
          ),
        },
        question_type: CreateFeedbackQuestionDto.question_type,
        options: {},
      };

      if (CreateFeedbackQuestionDto.options) {
        await Promise.all(
          Object.entries(CreateFeedbackQuestionDto.options).map(
            async ([key, value]) => {
              payload.options[key] = {
                en: value,
                ar: await this.localService.translateText(
                  value,
                  Language.ARABIC,
                ),
              };
            },
          ),
        );
      }

      await this.feedbackQuestionRepo.create(payload);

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
    const payload: Partial<FeedbackQuePayload> = {};

    try {
      const findQuestion = await this.findById(id);

      if (updateFeedbackQuestionDto.question) {
        const findDoc = await this.feedbackQuestionRepo.findByQuestion(
          updateFeedbackQuestionDto.question,
        );

        if (findDoc && findDoc.id !== findQuestion.data.id) {
          throw new BadRequestException('Feedback question already exist!');
        }

        payload.question = {
          en: updateFeedbackQuestionDto.question,
          ar: await this.localService.translateText(
            updateFeedbackQuestionDto.question,
            Language.ARABIC,
          ),
        };
      }

      if (updateFeedbackQuestionDto.question_type) {
        payload.question_type = updateFeedbackQuestionDto.question_type;
      }

      if (updateFeedbackQuestionDto.isActive !== undefined) {
        payload.isActive = updateFeedbackQuestionDto.isActive;
      }

      if (updateFeedbackQuestionDto.options) {
        const Options: Record<number, LocalizedTextType> = {};

        await Promise.all(
          Object.entries(updateFeedbackQuestionDto.options).map(
            async ([key, value]) => {
              Options[key] = {
                en: value,
                ar: await this.localService.translateText(
                  value,
                  Language.ARABIC,
                ),
              };
            },
          ),
        );

        payload.options = Options;
      }

      await this.feedbackQuestionRepo.update(id, payload);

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
