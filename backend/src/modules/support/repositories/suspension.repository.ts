import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { Suspension, SuspensionStatus } from '../schemas/suspension.schema';

@Injectable()
export class SuspensionRepository {
  constructor(
    @InjectModel(Suspension.name)
    private readonly suspensionModel: Model<Suspension>,
  ) {}

  async findActiveByUserId(
    userId: string,
  ): Promise<MongoEntity<Suspension> | null> {
    if (!isValidObjectId(userId)) return null;
    return this.suspensionModel
      .findOne(
        {
          userId: new Types.ObjectId(userId),
          status: SuspensionStatus.ACTIVE,
        },
        { caseNo: 1, endsAt: 1, status: 1 },
      )
      .lean();
  }
}
