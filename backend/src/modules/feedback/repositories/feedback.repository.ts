import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';
import { UpdateFeedbackDto } from '../dto/create-feedback.dto';
import { Feedback, FeedbackDocument } from '../schemas/feedback.schema';

@Injectable()
export class FeedbackRepository {
  constructor(
    @InjectModel(Feedback.name)
    private feedbackModel: Model<FeedbackDocument>,
  ) {}

  async create(data: Partial<FeedbackDocument>): Promise<FeedbackDocument> {
    const feedback = new this.feedbackModel(data);
    return feedback.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Feedback>> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid feedback id!');
    }

    const query = this.feedbackModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throwNotFoundException('Feedback do not found!', id);
    }

    return findDoc;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Feedback>[]> {
    const isObjectId = isObjectIdOrHexString(userId);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.feedbackModel
      .find({ userId })
      .sort({ updatedAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Feedback>[]; total: number }> {
    const skip = page * limit;
    const findQuery: Record<string, unknown>[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push(
        { _id: new Types.ObjectId(text) },
        { userId: new Types.ObjectId(text) },
      );
    } else {
      const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      findQuery.push({ description: { $regex: escapedText, $options: 'i' } });
    }

    const query = this.feedbackModel
      .find({ $or: findQuery })
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.feedbackModel.countDocuments({ $or: findQuery }),
    ]);

    return { data, total };
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Feedback>[]; total: number }> {
    const skip = page * limit;

    const query = this.feedbackModel
      .find({})
      .sort({ updatedAt: -1, _id: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.feedbackModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async update(id: string, data: UpdateFeedbackDto): Promise<FeedbackDocument> {
    const updated = await this.feedbackModel.findByIdAndUpdate(
      id,
      { $set: toDotNotation(data as Record<string, unknown>) },
      { returnDocument: 'after' },
    );

    if (!updated) {
      throwNotFoundException('Feedback do not found!', id);
    }

    return updated;
  }

  async deleteById(id: string): Promise<FeedbackDocument | null> {
    return this.feedbackModel.findByIdAndDelete(id);
  }

  async deleteByUserId(userId: string) {
    return this.feedbackModel.deleteMany({ userId });
  }
}
