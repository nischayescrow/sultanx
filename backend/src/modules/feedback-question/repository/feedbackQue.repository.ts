import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  FeedbackQuestion,
  FeedbackQuestionDocument,
} from '../schemas/feedbackQue.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class FeedbackQuetionRepository {
  constructor(
    @InjectModel(FeedbackQuestion.name)
    private feedbackQuestionModel: Model<FeedbackQuestionDocument>,
  ) {}
  /** Loads an active question by id; `all` toggles the isActive filter. */
  async findById(
    id: string,
    all: boolean = true,
    projection?: MongoProjection,
  ): Promise<MongoEntity<FeedbackQuestion>> {
    const query = this.feedbackQuestionModel.findOne({
      _id: id,
      isActive: all,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Question do not fonud!', id);
      throw new NotFoundException('Question do not fonud!');
    }

    return findDoc;
  }

  /** Paginated or full list of active feedback questions for CMS or client fetch. */
  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<FeedbackQuestion>[];
    total: number;
  }> {
    const skip = page * limit;
    const totalQuestions = await this.feedbackQuestionModel.countDocuments({});

    const query = all
      ? this.feedbackQuestionModel.find({ isActive: true })
      : this.feedbackQuestionModel
          .find({ isActive: true })
          .limit(limit)
          .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return {
      data: findDocs,
      total: totalQuestions,
    };
  }
}
