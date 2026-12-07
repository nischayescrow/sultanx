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

  /**
   * Sets the role only while the player is still in `crewId` with one of
   * `from` (one write, so two quick taps cannot both pass the check).
   */
  async setRoleIf(
    userId: string,
    crewId: string,
    from: CrewRole[],
    to: CrewRole,
  ): Promise<boolean> {
    const updated = await this.memberModel
      .findOneAndUpdate(
        {
          userId: new Types.ObjectId(userId),
          crewId: new Types.ObjectId(crewId),
          role: { $in: from },
        },
        { $set: { role: to } },
        { returnDocument: 'after' },
      )
      .lean();
    return updated !== null;
  }

  async deleteByUserId(userId: string): Promise<void> {
    await this.memberModel.deleteOne({ userId: new Types.ObjectId(userId) });
  }

  /** Removes the row only while the player is in `crewId` with one of `roles`; true when a row went. */
  async deleteFromCrew(
    userId: string,
    crewId: string,
    roles: CrewRole[],
  ): Promise<boolean> {
    const result = await this.memberModel.deleteOne({
      userId: new Types.ObjectId(userId),
      crewId: new Types.ObjectId(crewId),
      role: { $in: roles },
    });
    return result.deletedCount === 1;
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
