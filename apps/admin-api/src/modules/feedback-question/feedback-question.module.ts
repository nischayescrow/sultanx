import { Module } from '@nestjs/common';
import { FeedbackQuestionService } from './feedback-question.service';
import { FeedbackQuestionController } from './feedback-question.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionSchema,
} from './schemas/feedbackQue.schema';
import { FeedbackQuestionRepository } from './repositories/feedback-question.repository';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FeedbackQuestion.name, schema: FeedbackQuestionSchema },
    ]),
    LocalizationModule,
    RedisModule,
  ],
  controllers: [FeedbackQuestionController],
  providers: [FeedbackQuestionService, FeedbackQuestionRepository],
  exports: [FeedbackQuestionService],
})
export class FeedbackQuestionModule {}
