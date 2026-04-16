import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionDocument,
} from '../schemas/feedbackQue.schema';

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

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<{
    data: FeedbackQuestionDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const questions = all
      ? await this.feedbackQuestionModel.find({})
      : await this.feedbackQuestionModel.find({}).limit(limit).skip(skip);

    const totalQuestions = await this.feedbackQuestionModel.countDocuments({});

    return {
      data: questions,
      total: totalQuestions,
    };
  }
}
