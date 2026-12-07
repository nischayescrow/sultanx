import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { Crew, CrewDocument, CrewVisibility } from '../schemas/crew.schema';

export type CreateCrewRecord = {
  name: string;
  nameLower: string;
  tag: string;
  emblemId: number;
  visibility: CrewVisibility;
  crewCode: string;
  leaderId: string;
  memberCount: number;
};

@Injectable()
export class CrewRepository {
  constructor(
    @InjectModel(Crew.name)
    private readonly crewModel: Model<CrewDocument>,
  ) {}

  async create(data: CreateCrewRecord): Promise<CrewDocument> {
    return new this.crewModel({
      ...data,
      leaderId: new Types.ObjectId(data.leaderId),
    }).save();
  }

  async findById(id: string): Promise<MongoEntity<Crew> | null> {
    return this.crewModel.findById(id).lean();
  }

  async nameTaken(nameLower: string, exceptId?: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({
        nameLower,
        ...(exceptId ? { _id: { $ne: new Types.ObjectId(exceptId) } } : {}),
      })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  async tagTaken(tag: string, exceptId?: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({
        tag,
        ...(exceptId ? { _id: { $ne: new Types.ObjectId(exceptId) } } : {}),
      })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  async codeTaken(crewCode: string): Promise<boolean> {
    const doc = await this.crewModel
      .findOne({ crewCode })
      .select({ _id: 1 })
      .lean();
    return !!doc;
  }

  async search(
    text: string | undefined,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<Crew>[]; total: number }> {
    const filter: Record<string, unknown> = {};
    const query = text?.trim();

    if (query) {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = [
        { name: { $regex: escaped, $options: 'i' } },
        { tag: { $regex: escaped, $options: 'i' } },
        { crewCode: { $regex: escaped, $options: 'i' } },
      ];
    }

    const [data, total] = await Promise.all([
      this.crewModel
        .find(filter)
        .sort({ memberCount: -1, name: 1 })
        .skip(page * limit)
        .limit(limit)
        .lean(),
      this.crewModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async updateById(
    id: string,
    patch: Partial<
      Pick<Crew, 'name' | 'nameLower' | 'tag' | 'emblemId' | 'visibility'>
    >,
  ): Promise<MongoEntity<Crew> | null> {
    return this.crewModel
      .findByIdAndUpdate(id, { $set: patch }, { new: true })
      .lean();
  }

  async setLeaderId(id: string, leaderId: string): Promise<void> {
    await this.crewModel.updateOne(
      { _id: new Types.ObjectId(id) },
      { $set: { leaderId: new Types.ObjectId(leaderId) } },
    );
  }

  async decrementMemberCount(id: string): Promise<void> {
    await this.crewModel.updateOne(
      { _id: new Types.ObjectId(id), memberCount: { $gt: 1 } },
      { $inc: { memberCount: -1 } },
    );
  }

  async deleteById(id: string): Promise<void> {
    await this.crewModel.deleteOne({ _id: new Types.ObjectId(id) });
  }
}
