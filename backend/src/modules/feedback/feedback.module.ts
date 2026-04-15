import { Module } from '@nestjs/common';
import { FeedbackService } from './feedback.service';
import { FeedbackController } from './feedback.controller';
import { MongooseModule } from '@nestjs/mongoose';
import { Feedback, FeedbackSchema } from './schemas/feedback.schema';
import { FeedbackRepository } from './repositories/feedback.repository';
import { FeedbackQuetionRepository } from './repositories/feedback-question.repository';
import { FeedbackQuestion, FeedbackQuestionSchema } from './schemas/feedback-question.schema';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Feedback.name, schema: FeedbackSchema },
      { name: FeedbackQuestion.name, schema: FeedbackQuestionSchema },
    ]),
  ],
  controllers: [FeedbackController],
  providers: [FeedbackService, FeedbackRepository, FeedbackQuetionRepository],
  exports: [FeedbackService],
})
export class FeedbackModule {}
