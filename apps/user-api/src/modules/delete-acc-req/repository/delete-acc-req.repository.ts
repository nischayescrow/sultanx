import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  DeleteAccReq,
  DeleteAccReqDocument,
  DeleteAccReqStatus,
} from '../schema/delete-acc-req.schema';
import {
  CreateDeleteAccReqDto,
  UpdateDeleteAccReqDto,
} from '../dto/create-delete-acc-req.dto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class DeleteAccReqRepository {
  constructor(
    @InjectModel(DeleteAccReq.name)
    private deleteAccReqModel: Model<DeleteAccReqDocument>,
  ) {}

  /** Inserts a new account-deletion request document. */
  async create(data: CreateDeleteAccReqDto): Promise<DeleteAccReqDocument> {
    const delReq = new this.deleteAccReqModel(data);
    return await delReq.save();
  }

  /** Loads one deletion request by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>> {
    const query = this.deleteAccReqModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Delete request do not fonud!', id);
      throw new NotFoundException('Delete request do not fonud!');
    }

    return findDoc;
  }

  /** All deletion requests submitted by a given user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>[]> {
    const query = this.deleteAccReqModel.find({
      userId,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Delete request do not fonud!', userId);
      throw new NotFoundException('Delete request do not fonud!');
    }

    return findDoc;
  }

  /** Single pending request for a user, or null when none is open. */
  async findPendingByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    const query = this.deleteAccReqModel.findOne({
      userId,
      status: DeleteAccReqStatus.PENDING,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      return null;
    }

    return findDoc;
  }

  /** Open request for cancel/login checks: PENDING or DELETING. */
  async findOpenByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq> | null> {
    const query = this.deleteAccReqModel.findOne({
      userId,
      status: {
        $in: [DeleteAccReqStatus.PENDING, DeleteAccReqStatus.DELETING],
      },
    });

    if (projection) {
      query.select(projection);
    }

    return (await query.lean()) ?? null;
  }

  /** Rows eligible for processing: pending/deleting status and `deleteAt` in the past. */
  async findAllPendingReq(
    projection?: MongoProjection,
  ): Promise<MongoEntity<DeleteAccReq>[]> {
    const query = this.deleteAccReqModel.find({
      $or: [
        { status: DeleteAccReqStatus.PENDING },
        { status: DeleteAccReqStatus.DELETING },
      ],
      deleteAt: { $lte: new Date(Date.now()) },
    });

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return findDocs;
  }

  /** Persists status and metadata changes on an existing request. */
  async update(
    id: string,
    data: UpdateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument | null> {
    const updated = await this.deleteAccReqModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    return updated;
  }

  /** Hard-deletes a deletion request by id. */
  async delete(id: string): Promise<DeleteAccReqDocument | null> {
    return await this.deleteAccReqModel.findByIdAndDelete(id);
  }
}
