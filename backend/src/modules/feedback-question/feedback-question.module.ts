import { Module } from '@nestjs/common';
import { FeedbackQuestionService } from './feedback-question.service';
import { FeedbackQuestionController } from './feedback-question.controller';
import { MongooseModule } from '@nestjs/mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionSchema,
} from './schemas/feedbackQue.schema';
import { FeedbackQuetionRepository } from './repository/feedbackQue.repository';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: FeedbackQuestion.name, schema: FeedbackQuestionSchema },
    ]),
  ],
  controllers: [FeedbackQuestionController],
  providers: [FeedbackQuestionService, FeedbackQuetionRepository],
  exports: [FeedbackQuestionService],
})
export class FeedbackQuestionModule {}
