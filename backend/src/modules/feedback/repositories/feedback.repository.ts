import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import { Feedback, FeedbackDocument } from '../schemas/feedback.schema';
import { UpdateFeedbackDto } from '../dto/update-feedback.dto';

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

  async findById(id: string, all: boolean): Promise<FeedbackDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid feedback id!');
    }

    // console.log('findById: ', id);

    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          isDeleted: false,
        };

    return await this.feedbackModel.findOne(findQuery);
  }

  async findByUserId(
    id: string,
    all: boolean,
  ): Promise<FeedbackDocument[] | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    // console.log('findById: ', id);

    const findQuery = all
      ? {
          user_id: id,
        }
      : {
          user_id: id,
          isDeleted: false,
        };

    return await this.feedbackModel.find(findQuery).sort({ updatedAt: -1 });
  }

  async findAll(all: boolean): Promise<FeedbackDocument[]> {
    const findQuery = all
      ? {}
      : {
          isDeleted: false,
        };

    return await this.feedbackModel.find(findQuery);
  }

  async update(
    id: string,
    data: UpdateFeedbackDto,
  ): Promise<UpdateFeedbackDto | null> {
    return await this.feedbackModel.findByIdAndUpdate(id, data);
  }

  async delete(id: string): Promise<FeedbackDocument | null> {
    return await this.feedbackModel.findByIdAndDelete(id);
  }
}
