import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';
import {
  FeedbackQuestion,
  FeedbackQuestionDocument,
} from '../schemas/feedbackQue.schema';
import { FeedbackQuestionPayload } from '../types/feedback-question.type';

interface FeedbackQuestionListResult {
  data: MongoEntity<FeedbackQuestion>[];
  total: number;
}

@Injectable()
export class FeedbackQuestionRepository {
  constructor(
    @InjectModel(FeedbackQuestion.name)
    private readonly feedbackQuestionModel: Model<FeedbackQuestionDocument>,
  ) {}

  async create(
    data: FeedbackQuestionPayload,
  ): Promise<FeedbackQuestionDocument> {
    return new this.feedbackQuestionModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FeedbackQuestion>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid question id!');
    }

    const query = this.feedbackQuestionModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const question = await query.lean();

    if (!question) {
      throwNotFoundException('Feedback question not found!', id);
    }

    return question;
  }

  async findByQuestion(
    question: string,
  ): Promise<MongoEntity<FeedbackQuestion> | null> {
    return this.feedbackQuestionModel
      .findOne({ 'question.en': this.exactRegex(question) })
      .lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<FeedbackQuestionListResult> {
    const query = this.feedbackQuestionModel
      .find({})
      .sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.feedbackQuestionModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<FeedbackQuestionListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchQuery = isValidObjectId(text)
      ? { _id: new Types.ObjectId(text) }
      : { 'question.en': { $regex: escapedText, $options: 'i' } };

    const query = this.feedbackQuestionModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.feedbackQuestionModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<FeedbackQuestionPayload>,
  ): Promise<MongoEntity<FeedbackQuestion>> {
    const current = await this.findById(id);

    if (
      data.options &&
      Object.keys(data.options).length <
        Object.keys(current.options ?? {}).length
    ) {
      await this.feedbackQuestionModel.findByIdAndUpdate(id, {
        $set: { options: {} },
      });
    }

    const question = await this.feedbackQuestionModel
      .findByIdAndUpdate(
        id,
        { $set: toDotNotation(data) },
        { returnDocument: 'after' },
      )
      .lean();

    if (!question) {
      throwNotFoundException('Feedback question not found!', id);
    }

    return question;
  }

  async deleteById(id: string): Promise<MongoEntity<FeedbackQuestion>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid question id!');
    }

    const question = await this.feedbackQuestionModel
      .findByIdAndDelete(id)
      .lean();

    if (!question) {
      throwNotFoundException('Feedback question not found!', id);
    }

    return question;
  }

  private exactRegex(value: string): RegExp {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escapedValue}$`, 'i');
  }
}
