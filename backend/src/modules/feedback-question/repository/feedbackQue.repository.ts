import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionDocument,
} from '../schemas/feedbackQue.schema';
import { toDotNotation } from '@/utils/helperFunctions';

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
    return await this.feedbackQuestionModel.findOne({ question: { en: que } });
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: FeedbackQuestionDocument[]; total: number }> {
    const skip = page * limit;

    let findQuery: Record<string, any> = {};

    if (Types.ObjectId.isValid(text)) {
      findQuery = { _id: new Types.ObjectId(text) };
    } else {
      findQuery = { question: { $regex: text, $options: 'i' } };
    }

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
    const findQue = await this.findById(id);

    if (!findQue) throw new NotFoundException('Qustion do not found!');

    if (
      data.options &&
      Object.keys(data.options).length < Object.keys(findQue.options).length
    ) {
      await this.feedbackQuestionModel.findByIdAndUpdate(id, {
        $set: { options: {} },
      });
    }

    const updatedData = toDotNotation(data);

    console.log('updatedData: ', updatedData);

    return await this.feedbackQuestionModel.findByIdAndUpdate(id, {
      $set: updatedData,
    });
  }

  async delete(id: string): Promise<FeedbackQuestionDocument | null> {
    return await this.feedbackQuestionModel.findByIdAndDelete(id);
  }
}
