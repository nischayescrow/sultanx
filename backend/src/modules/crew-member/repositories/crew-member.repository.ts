import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  CrewMember,
  CrewMemberDocument,
  CrewRole,
} from '../schemas/crew-member.schema';

@Injectable()
export class CrewMemberRepository {
  constructor(
    @InjectModel(CrewMember.name)
    private readonly memberModel: Model<CrewMemberDocument>,
  ) {}

  async create(data: {
    crewId: string;
    userId: string;
    role: CrewRole;
  }): Promise<CrewMemberDocument> {
    return new this.memberModel({
      crewId: new Types.ObjectId(data.crewId),
      userId: new Types.ObjectId(data.userId),
      role: data.role,
    }).save();
  }

  async findByUserId(userId: string): Promise<MongoEntity<CrewMember> | null> {
    return this.memberModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean();
  }

  async findByCrewId(crewId: string): Promise<MongoEntity<CrewMember>[]> {
    return this.memberModel
      .find({ crewId: new Types.ObjectId(crewId) })
      .sort({ role: 1, createdAt: 1 })
      .lean();
  }

  async setRole(userId: string, role: CrewRole): Promise<void> {
    await this.memberModel.updateOne(
      { userId: new Types.ObjectId(userId) },
      { $set: { role } },
    );
  }

  async countByRole(crewId: string, role: CrewRole): Promise<number> {
    return this.memberModel.countDocuments({
      crewId: new Types.ObjectId(crewId),
      role,
    });
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.memberModel.deleteOne({ userId: new Types.ObjectId(userId) });
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.memberModel.deleteMany({ crewId: new Types.ObjectId(crewId) });
  }

  async findAllUserIds(crewId: string): Promise<string[]> {
    const rows = await this.memberModel
      .find({ crewId: new Types.ObjectId(crewId) }, { userId: 1 })
      .lean();

    return rows.map((row) => String(row.userId));
  }

  async findUserIdsAfter(
    crewId: string,
    afterUserId: string | null,
    limit: number,
  ): Promise<string[]> {
    const filter: Record<string, unknown> = {
      crewId: new Types.ObjectId(crewId),
    };

    if (afterUserId) {
      filter.userId = { $gt: new Types.ObjectId(afterUserId) };
    }

    const rows = await this.memberModel
      .find(filter, { userId: 1 })
      .sort({ userId: 1 })
      .limit(limit)
      .lean();

    return rows.map((row) => String(row.userId));
  }
}
