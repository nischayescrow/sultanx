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
    const member = new this.memberModel({
      crewId: new Types.ObjectId(data.crewId),
      userId: new Types.ObjectId(data.userId),
      role: data.role,
    });
    return await member.save();
  }

  async findByUserId(userId: string): Promise<MongoEntity<CrewMember> | null> {
    return await this.memberModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean();
  }

  async findByUserIds(userIds: string[]): Promise<MongoEntity<CrewMember>[]> {
    if (userIds.length === 0) return [];
    return await this.memberModel
      .find({
        userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
      })
      .lean();
  }

  async findByCrewId(crewId: string): Promise<MongoEntity<CrewMember>[]> {
    return await this.memberModel
      .find({ crewId: new Types.ObjectId(crewId) })
      .sort({ role: 1, createdAt: 1 })
      .lean();
  }

  async setRole(
    userId: string,
    role: CrewRole,
  ): Promise<MongoEntity<CrewMember> | null> {
    return await this.memberModel
      .findOneAndUpdate(
        { userId: new Types.ObjectId(userId) },
        { $set: { role } },
        { returnDocument: 'after' },
      )
      .lean();
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.memberModel.deleteOne({ userId: new Types.ObjectId(userId) });
  }

  async countByRole(crewId: string, role: CrewRole): Promise<number> {
    return await this.memberModel.countDocuments({
      crewId: new Types.ObjectId(crewId),
      role,
    });
  }

  async deleteByCrewId(crewId: string): Promise<void> {
    await this.memberModel.deleteMany({
      crewId: new Types.ObjectId(crewId),
    });
  }
}
