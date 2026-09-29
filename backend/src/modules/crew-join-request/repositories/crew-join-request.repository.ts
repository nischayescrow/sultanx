import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewJoinKind,
  CrewJoinRequest,
  CrewJoinRequestDocument,
  CrewJoinStatus,
} from '../schemas/crew-join-request.schema';

@Injectable()
export class CrewJoinRequestRepository {
  constructor(
    @InjectModel(CrewJoinRequest.name)
    private readonly requestModel: Model<CrewJoinRequestDocument>,
  ) {}

  async findPendingByCrew(
    crewId: string,
    kind: CrewJoinKind,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    return await this.requestModel
      .find({
        crewId: new Types.ObjectId(crewId),
        kind,
        status: CrewJoinStatus.PENDING,
      })
      .sort({ createdAt: 1 })
      .lean();
  }

  async findPendingForUser(
    userId: string,
    kind: CrewJoinKind,
  ): Promise<MongoEntity<CrewJoinRequest>[]> {
    return await this.requestModel
      .find({
        userId: new Types.ObjectId(userId),
        kind,
        status: CrewJoinStatus.PENDING,
      })
      .sort({ createdAt: -1 })
      .lean();
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }
}
