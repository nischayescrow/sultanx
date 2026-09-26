import { BadRequestException, Injectable } from '@nestjs/common';
import { FeedbackRepository } from './repositories/feedback.repository';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { Types } from 'mongoose';
import { FeedbackQuestionService } from '../feedback-question/feedback-question.service';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class FeedbackService {
  constructor(
    private readonly feedbackRepo: FeedbackRepository,
    private readonly feedbackQuestionService: FeedbackQuestionService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
  ) {}

  /** Validates question ids, stores user feedback, and clears cached feedback for that user. */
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

      const userLang = await this.gameSettingService.getUserLang(userId);

      return {
        message: this.localService.translateByI18(
          'common.FeedbackCreatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Removes all feedback documents for a user during account deletion. */
  async deleteByUserId(user_id: string) {
    try {
      await this.feedbackRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
