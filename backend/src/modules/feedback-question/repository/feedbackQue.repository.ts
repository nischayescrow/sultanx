import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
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

  async create(
    data: Partial<FeedbackQuestionDocument>,
  ): Promise<FeedbackQuestionDocument> {
    const question = new this.feedbackQuestionModel(data);
    return await question.save();
  }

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

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: FeedbackQuestionDocument[]; total: number }> {
    const skip = page * limit;
    const findQuery = { question: { $regex: text, $options: 'i' } };

    const questions = await this.feedbackQuestionModel
      .find(findQuery)
      .limit(limit)
      .skip(skip);

    const totalQuestions =
      await this.feedbackQuestionModel.countDocuments(findQuery);

    return {
      data: questions,
      total: totalQuestions,
    };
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

  async update(
    id: string,
    data: Partial<FeedbackQuestionDocument>,
  ): Promise<FeedbackQuestionDocument | null> {
    return await this.feedbackQuestionModel.findByIdAndUpdate(id, data);
  }

  async delete(id: string): Promise<FeedbackQuestionDocument | null> {
    return await this.feedbackQuestionModel.findByIdAndDelete(id);
  }
}
