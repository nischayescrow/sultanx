import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewConfig,
  CrewConfigDocument,
  CrewConfigStatus,
} from '../schemas/crew-config.schema';

export type CrewConfigWrite = {
  status: CrewConfigStatus;
  maxMembers: number;
  memberSeasonRankXpCap: number;
  maxOfficers: number;
  nameMinLength: number;
  nameMaxLength: number;
  tagMinLength: number;
  tagMaxLength: number;
  emblemIds: number[];
};

@Injectable()
export class CrewConfigRepository {
  constructor(
    @InjectModel(CrewConfig.name)
    private readonly configModel: Model<CrewConfigDocument>,
  ) {}

  async findOne(): Promise<MongoEntity<CrewConfig> | null> {
    return await this.configModel.findOne().lean();
  }

  async findActive(): Promise<MongoEntity<CrewConfig> | null> {
    return await this.configModel
      .findOne({ status: CrewConfigStatus.ACTIVE })
      .lean();
  }

  async create(data: CrewConfigWrite): Promise<CrewConfigDocument> {
    const doc = new this.configModel(data);
    return await doc.save();
  }

  /** Fills the cap on documents created before the field existed. */
  async backfillMemberSeasonRankXpCap(cap: number): Promise<number> {
    const result = await this.configModel.updateMany(
      {
        $or: [
          { memberSeasonRankXpCap: { $exists: false } },
          { memberSeasonRankXpCap: null },
        ],
      },
      { $set: { memberSeasonRankXpCap: cap } },
    );
    return result.modifiedCount ?? 0;
  }
}
