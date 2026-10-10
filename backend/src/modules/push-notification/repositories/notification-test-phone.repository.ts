import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  NotificationTestPhone,
  NotificationTestPhoneDocument,
} from '../schemas/notification-test-phone.schema';

export type TestPhoneRecord = NotificationTestPhone & { _id: Types.ObjectId };

@Injectable()
export class NotificationTestPhoneRepository {
  constructor(
    @InjectModel(NotificationTestPhone.name)
    private readonly phoneModel: Model<NotificationTestPhoneDocument>,
  ) {}

  async list(): Promise<TestPhoneRecord[]> {
    return this.phoneModel.find().sort({ createdAt: 1 }).lean<TestPhoneRecord[]>();
  }

  async count(): Promise<number> {
    return this.phoneModel.countDocuments();
  }

  async findByUserId(userId: string): Promise<TestPhoneRecord | null> {
    return this.phoneModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .lean<TestPhoneRecord>();
  }

  async create(entry: {
    userId: string;
    label: string;
    createdBy: string;
  }): Promise<TestPhoneRecord> {
    const created = await this.phoneModel.create({
      userId: new Types.ObjectId(entry.userId),
      label: entry.label,
      createdBy: new Types.ObjectId(entry.createdBy),
    });
    return created.toObject() as TestPhoneRecord;
  }

  async deleteById(id: string): Promise<TestPhoneRecord | null> {
    return this.phoneModel
      .findByIdAndDelete(id)
      .lean<TestPhoneRecord>();
  }
}
