import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { Feedback, FeedbackDocument } from '../schemas/feedback.schema';
import { UpdateFeedbackDto } from '../dto/create-feedback.dto';
import { toDotNotation } from '@/utils/helperFunctions';

@Injectable()
export class FeedbackRepository {
  constructor(
    @InjectModel(Feedback.name)
    private feedbackModel: Model<FeedbackDocument>,
  ) {}

  async create(data: Partial<FeedbackDocument>): Promise<FeedbackDocument> {
    const feedback = new this.feedbackModel(data);
    return await feedback.save();
  }

  async findById(id: string): Promise<FeedbackDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid feedback id!');
    }

    // console.log('findById: ', id);

    return await this.feedbackModel.findOne({ _id: id });
  }

  async findByUserId(id: string): Promise<FeedbackDocument[] | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    // console.log('findById: ', id);

    return await this.feedbackModel
      .find({ user_id: id })
      .sort({ updatedAt: -1 });
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: FeedbackDocument[]; total: number }> {
    const skip = page * limit;

    const findQuery: any[] = [];

    if (Types.ObjectId.isValid(text)) {
      findQuery.push({ _id: new Types.ObjectId(text) });
      findQuery.push({ user_id: new Types.ObjectId(text) });
    } else {
      findQuery.push({ description: { $regex: text, $options: 'i' } });
    }

    const feedbacks = await this.feedbackModel
      .find({ $or: findQuery })
      .limit(limit)
      .skip(skip);

    const totalFeedbacks = await this.feedbackModel.countDocuments({
      $or: findQuery,
    });

    return {
      data: feedbacks,
      total: totalFeedbacks,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: FeedbackDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const feedbacks = await this.feedbackModel.find({}).limit(limit).skip(skip);

    const totalFeedbacks = await this.feedbackModel.countDocuments({});

    return {
      data: feedbacks,
      total: totalFeedbacks,
    };
  }

  async update(
    id: string,
    data: UpdateFeedbackDto,
  ): Promise<UpdateFeedbackDto | null> {
    const updatedData = toDotNotation(data);

    return await this.feedbackModel.findByIdAndUpdate(id, updatedData);
  }

  async delete(id: string): Promise<FeedbackDocument | null> {
    return await this.feedbackModel.findByIdAndDelete(id);
  }
}
