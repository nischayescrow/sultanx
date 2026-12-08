import { BadRequestException, Injectable } from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { escapeRegex, removeUndefined } from '@/utils/helperFunctions';
import {
  DeleteAccReq,
  DeleteAccReqDocument,
  DeleteAccReqStatus,
} from '../schemas/delete-acc-req.schema';
import { DeleteAccReqPayload } from '../types/delete-acc-req.type';

interface DeleteAccReqListResult {
  data: MongoEntity<DeleteAccReq>[];
  total: number;
}

@Injectable()
export class DeleteAccReqRepository {
  constructor(
    @InjectModel(DeleteAccReq.name)
    private readonly deleteAccReqModel: Model<DeleteAccReqDocument>,
  ) {}

  async create(data: DeleteAccReqPayload): Promise<DeleteAccReqDocument> {
    return new this.deleteAccReqModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid delete account request id!');
    }

    const query = this.deleteAccReqModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const request = await query.lean();

    if (!request) {
      throwNotFoundException('Delete account request not found!', id);
    }

    return request;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>[]> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.deleteAccReqModel
      .find({ userId })
      .sort({ requestedAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findPendingByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.deleteAccReqModel.findOne({
      userId,
      status: DeleteAccReqStatus.PENDING,
    });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /** The newest open request (PENDING or DELETING), as DriftGame's `findOpenByUserId`. */
  async findOpenByUserId(
    userId: string,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    return this.deleteAccReqModel
      .findOne({
        userId,
        status: {
          $in: [DeleteAccReqStatus.PENDING, DeleteAccReqStatus.DELETING],
        },
      })
      .sort({ requestedAt: -1, _id: -1 })
      .lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<DeleteAccReqListResult> {
    const query = this.deleteAccReqModel
      .find({})
      .sort({ requestedAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.deleteAccReqModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<DeleteAccReqListResult> {
    const searchQuery = isValidObjectId(text)
      ? {
          $or: [
            { _id: new Types.ObjectId(text) },
            { userId: new Types.ObjectId(text) },
          ],
        }
      : { status: { $regex: escapeRegex(text), $options: 'i' } };

    const query = this.deleteAccReqModel
      .find(searchQuery)
      .sort({ requestedAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.deleteAccReqModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<DeleteAccReqPayload>,
  ): Promise<MongoEntity<DeleteAccReq>> {
    const request = await this.deleteAccReqModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        { returnDocument: 'after' },
      )
      .lean();

    if (!request) {
      throwNotFoundException('Delete account request not found!', id);
    }

    return request;
  }

  async deleteById(id: string): Promise<MongoEntity<DeleteAccReq>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid delete account request id!');
    }

    const request = await this.deleteAccReqModel.findByIdAndDelete(id).lean();

    if (!request) {
      throwNotFoundException('Delete account request not found!', id);
    }

    return request;
  }

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.deleteAccReqModel.deleteMany({ userId });
    return result.deletedCount ?? 0;
  }
}
