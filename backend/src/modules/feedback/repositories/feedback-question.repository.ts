import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionDocument,
} from '../schemas/feedback-question.schema';

@Injectable()
export class FeedbackQuetionRepository {
  constructor(
    @InjectModel(FeedbackQuestion.name)
    private feedbackQuestionModel: Model<FeedbackQuestionDocument>,
  ) {}

  async findById(id: string): Promise<FeedbackQuestionDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid question id!');
    }

    // console.log('findById: ', id);

    const findQuery = {
      _id: id,
    };

    return await this.feedbackQuestionModel.findOne(findQuery);
  }

  async findByQuestion(que: string): Promise<FeedbackQuestionDocument | null> {
    return await this.feedbackQuestionModel.findOne({ question: que });
  }

  async findAll(): Promise<{
    data: FeedbackQuestionDocument[];
  }> {
    const questions = await this.feedbackQuestionModel.find({ isActive: true });

    return {
      data: questions,
    };
  }
}
