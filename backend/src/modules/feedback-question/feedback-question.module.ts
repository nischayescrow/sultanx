import { Module } from '@nestjs/common';
import { FeedbackQuestionService } from './feedback-question.service';
import { FeedbackQuestionController } from './feedback-question.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionSchema,
} from './schemas/feedbackQue.schema';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';
import { GameSettingModule } from '../game-setting/game-setting.module';
import { LocalizationModule } from '../localization/localization.module';
import { RedisModule } from '../redis/redis.module';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FeedbackQuestion.name, schema: FeedbackQuestionSchema },
    ]),
    GameSettingModule,
    LocalizationModule,
    RedisModule,
  ],
  controllers: [FeedbackQuestionController],
  providers: [FeedbackQuestionService, FeedbackQuetionRepository],
  exports: [FeedbackQuestionService],
})
export class FeedbackQuestionModule {}
