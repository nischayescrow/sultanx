import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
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

  async findAll(): Promise<FeedbackDocument[]> {
    return await this.feedbackModel.find({});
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
