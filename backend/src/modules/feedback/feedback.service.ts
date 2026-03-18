import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FeedbackRepository } from './repositories/feedback.repository';
import { FeedbackDocType } from './types/feedback.type';
import { FeedbackDocument } from './schemas/feedback.schema';
import { CreateFeedbackDto } from './dto/create-feedback.dto';
import { UpdateFeedbackDto } from './dto/update-feedback.dto';
import { isObjectIdOrHexString, Types } from 'mongoose';

@Injectable()
export class FeedbackService {
  constructor(private readonly feedbackRepo: FeedbackRepository) {}

  async findById(id: string, all: boolean = false) {
    try {
      const findFeedback = await this.feedbackRepo.findById(id, all);

      // console.log('findById', findFeedback);

      if (!findFeedback) {
        throw new NotFoundException('Feedback do not found!');
      }

      const data = {
        id: findFeedback.id,
        user_id: findFeedback.user_id,
        rating: findFeedback.rating,
        description: findFeedback.description,
        createdAt: findFeedback.createdAt,
        updatedAt: findFeedback.updatedAt,
      };

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string, all: boolean = false) {
    try {
      let data: FeedbackDocType[] = [];

      const findFeedback = await this.feedbackRepo.findByUserId(user_id, all);

      // console.log('findById', findFeedback);

      if (!findFeedback || findFeedback.length <= 0) {
        data = [];
      } else {
        data = findFeedback.map((fb) => ({
          id: fb.id,
          user_id: fb.user_id,
          rating: fb.rating,
          description: fb.description,
          createdAt: fb.createdAt,
          updatedAt: fb.updatedAt,
        }));
      }

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(id: string, createFeedbackDto: CreateFeedbackDto) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid user id!');
      }

      await this.feedbackRepo.create({
        ...createFeedbackDto,
        user_id: new Types.ObjectId(id),
      });

      return {
        message: 'Feedback created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateFeedbackDto: UpdateFeedbackDto) {
    try {
      await this.findById(id, true);

      await this.feedbackRepo.update(id, updateFeedbackDto);

      return {
        message: 'Feedback updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      // console.log('UpdateId: ', id);

      await this.updateById(id, { isDeleted: true });

      return {
        message: 'Feedback deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
