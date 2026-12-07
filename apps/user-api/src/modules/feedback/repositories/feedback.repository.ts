import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { Feedback, FeedbackDocument } from '../schemas/feedback.schema';
import { UpdateFeedbackDto } from '../dto/create-feedback.dto';
import { toDotNotation } from '@/utils/helperFunctions';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class FeedbackRepository {
  constructor(
    @InjectModel(Feedback.name)
    private feedbackModel: Model<FeedbackDocument>,
  ) {}

  /** Persists a feedback document linked to the submitting user. */
  async create(data: Partial<FeedbackDocument>): Promise<FeedbackDocument> {
    const feedback = new this.feedbackModel(data);
    return await feedback.save();
  }

  /** Loads one feedback row by id or throws not found. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Feedback>> {
    const query = this.feedbackModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Feedback do not fonud!', id);
      throw new NotFoundException('Feedback do not fonud!');
    }

    return findDoc;
  }

  /** Lists a user's feedback submissions newest first. */
  async findByUserId(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Feedback>[]> {
    const query = this.feedbackModel
      .find({ userId: id })
      .sort({ updatedAt: -1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Feedback do not fonud!', id);
      throw new NotFoundException('Feedback do not fonud!');
    }

    return findDoc;
  }

  /** Applies nested DTO fields via dot notation for partial updates. */
  async update(
    id: string,
    data: UpdateFeedbackDto,
  ): Promise<UpdateFeedbackDto | null> {
    const updatedData = toDotNotation(data);

    return await this.feedbackModel.findByIdAndUpdate(id, updatedData);
  }

  /** Deletes a single feedback document by id. */
  async delete(id: string): Promise<FeedbackDocument | null> {
    return await this.feedbackModel.findByIdAndDelete(id);
  }

  /** Deletes every feedback row owned by the given user id. */
  async deleteByUserId(userId: string) {
    return await this.feedbackModel.deleteMany({ userId });
  }
}
