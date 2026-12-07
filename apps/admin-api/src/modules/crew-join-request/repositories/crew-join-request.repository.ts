import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  CrewJoinRequest,
  CrewJoinRequestDocument,
} from '../schemas/crew-join-request.schema';

@Injectable()
export class CrewJoinRequestRepository {
  constructor(
    @InjectModel(CrewJoinRequest.name)
    private readonly requestModel: Model<CrewJoinRequestDocument>,
  ) {}

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.requestModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.requestModel.deleteMany({
      userId: new Types.ObjectId(userId),
    });
  }
}
