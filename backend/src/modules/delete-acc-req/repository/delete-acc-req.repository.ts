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
import { Injectable } from '@nestjs/common';

@Injectable()
export class DeleteAccReqRepository {
  constructor(
    @InjectModel(DeleteAccReq.name)
    private deleteAccReqModel: Model<DeleteAccReqDocument>,
  ) {}

  async create(data: CreateDeleteAccReqDto): Promise<DeleteAccReqDocument> {
    const delReq = new this.deleteAccReqModel(data);
    return await delReq.save();
  }

  async findById(id: string): Promise<DeleteAccReqDocument | null> {
    const delReq = await this.deleteAccReqModel.findOne({ _id: id });

    return delReq;
  }

  async findByUserId(user_id: string): Promise<DeleteAccReqDocument[]> {
    const delReqs = await this.deleteAccReqModel.find({
      user_id,
    });

    return delReqs;
  }

  async findPendingByUserId(
    user_id: string,
  ): Promise<DeleteAccReqDocument | null> {
    const delReq = await this.deleteAccReqModel.findOne({
      user_id,
      status: DeleteAccReqStatus.PENDING,
    });

    return delReq ?? null;
  }

  async findAllPendingReq(): Promise<DeleteAccReqDocument[]> {
    return await this.deleteAccReqModel.find({
      status: DeleteAccReqStatus.PENDING,
      deleteAt: { $lte: new Date(Date.now()) },
    });
  }

  async update(
    id: string,
    data: UpdateDeleteAccReqDto,
  ): Promise<DeleteAccReqDocument | null> {
    const updated = await this.deleteAccReqModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    return updated;
  }

  async delete(id: string): Promise<DeleteAccReqDocument | null> {
    return await this.deleteAccReqModel.findByIdAndDelete(id);
  }
}
