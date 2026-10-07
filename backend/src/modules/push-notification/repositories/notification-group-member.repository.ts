import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  NotificationGroupMember,
  NotificationGroupMemberDocument,
} from '../schemas/notification-group-member.schema';

@Injectable()
export class NotificationGroupMemberRepository {
  constructor(
    @InjectModel(NotificationGroupMember.name)
    private readonly memberModel: Model<NotificationGroupMemberDocument>,
  ) {}

  async count(groupId: string): Promise<number> {
    return this.memberModel.countDocuments({
      groupId: new Types.ObjectId(groupId),
    });
  }

  async countExisting(groupId: string, userIds: string[]): Promise<number> {
    return this.memberModel.countDocuments({
      groupId: new Types.ObjectId(groupId),
      userId: { $in: userIds.map((id) => new Types.ObjectId(id)) },
    });
  }

  async findAllUserIds(groupId: string): Promise<string[]> {
    const rows = await this.memberModel
      .find({ groupId: new Types.ObjectId(groupId) }, { userId: 1 })
      .lean();

    return rows.map((row) => String(row.userId));
  }

  async findUserIdsAfter(
    groupId: string,
    afterUserId: string | null,
    limit: number,
  ): Promise<string[]> {
    const filter: Record<string, unknown> = {
      groupId: new Types.ObjectId(groupId),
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

  async findPage(
    groupId: string,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<NotificationGroupMember>[]; total: number }> {
    const filter = { groupId: new Types.ObjectId(groupId) };
    const [data, total] = await Promise.all([
      this.memberModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean(),
      this.memberModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async addMany(groupId: string, userIds: string[]): Promise<void> {
    if (!userIds.length) return;

    const groupObjectId = new Types.ObjectId(groupId);
    await this.memberModel.bulkWrite(
      userIds.map((userId) => ({
        updateOne: {
          filter: {
            groupId: groupObjectId,
            userId: new Types.ObjectId(userId),
          },
          update: {
            $setOnInsert: {
              groupId: groupObjectId,
              userId: new Types.ObjectId(userId),
            },
          },
          upsert: true,
        },
      })),
    );
  }

  async remove(groupId: string, userId: string): Promise<void> {
    await this.memberModel.deleteOne({
      groupId: new Types.ObjectId(groupId),
      userId: new Types.ObjectId(userId),
    });
  }

  async deleteByGroupId(groupId: string): Promise<void> {
    await this.memberModel.deleteMany({
      groupId: new Types.ObjectId(groupId),
    });
  }
}
