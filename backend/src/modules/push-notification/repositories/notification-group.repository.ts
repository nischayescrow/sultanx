import { ConflictException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import {
  NotificationGroup,
  NotificationGroupDocument,
} from '../schemas/notification-group.schema';

@Injectable()
export class NotificationGroupRepository {
  constructor(
    @InjectModel(NotificationGroup.name)
    private readonly groupModel: Model<NotificationGroupDocument>,
  ) {}

  async create(data: {
    name: string;
    note: string | null;
    createdBy: string;
  }): Promise<MongoEntity<NotificationGroup>> {
    try {
      const created = await this.groupModel.create({
        name: data.name,
        nameLower: data.name.trim().toLowerCase(),
        note: data.note,
        createdBy: new Types.ObjectId(data.createdBy),
      });
      return created.toObject();
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new ConflictException('A group with this name already exists');
      }
      throw error;
    }
  }

  async findById(id: string): Promise<MongoEntity<NotificationGroup> | null> {
    return this.groupModel.findById(id).lean();
  }

  async search(
    text: string | undefined,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<NotificationGroup>[]; total: number }> {
    const filter: Record<string, unknown> = {};
    const trimmed = text?.trim();

    if (trimmed) {
      const safe = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.name = { $regex: safe, $options: 'i' };
    }

    const [data, total] = await Promise.all([
      this.groupModel
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean(),
      this.groupModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: { name?: string; note?: string | null },
  ): Promise<MongoEntity<NotificationGroup> | null> {
    const payload: Record<string, unknown> = {};
    if (data.name !== undefined) {
      payload.name = data.name;
      payload.nameLower = data.name.trim().toLowerCase();
    }
    if (data.note !== undefined) {
      payload.note = data.note;
    }

    try {
      return await this.groupModel
        .findByIdAndUpdate(id, payload, { returnDocument: 'after' })
        .lean();
    } catch (error: any) {
      if (error?.code === 11000) {
        throw new ConflictException('A group with this name already exists');
      }
      throw error;
    }
  }

  async deleteById(id: string): Promise<void> {
    await this.groupModel.findByIdAndDelete(id);
  }
}
