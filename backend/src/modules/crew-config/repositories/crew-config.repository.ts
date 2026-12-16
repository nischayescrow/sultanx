import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { DEFAULT_CREW_CONFIG } from '../defaults/default-crew-config';
import {
  CrewConfig,
  CrewConfigDocument,
  CrewConfigStatus,
} from '../schemas/crew-config.schema';

@Injectable()
export class CrewConfigRepository {
  constructor(
    @InjectModel(CrewConfig.name)
    private readonly configModel: Model<CrewConfigDocument>,
  ) {}

  async findOne(): Promise<MongoEntity<CrewConfig> | null> {
    return this.configModel.findOne().lean();
  }

  async findActive(): Promise<MongoEntity<CrewConfig> | null> {
    return this.configModel.findOne({ status: CrewConfigStatus.ACTIVE }).lean();
  }

  async countActive(): Promise<number> {
    return this.configModel.countDocuments({ status: CrewConfigStatus.ACTIVE });
  }

  async createDefault(): Promise<CrewConfigDocument> {
    return new this.configModel(DEFAULT_CREW_CONFIG).save();
  }

  async create(
    data: Omit<CrewConfig, 'createdAt' | 'updatedAt'>,
  ): Promise<CrewConfigDocument> {
    return new this.configModel(data).save();
  }

  async findById(id: string): Promise<MongoEntity<CrewConfig> | null> {
    return this.configModel.findById(id).lean();
  }

  async search(
    text: string | undefined,
    limit: number,
    page: number,
  ): Promise<{ data: MongoEntity<CrewConfig>[]; total: number }> {
    const filter: Record<string, unknown> = {};
    const query = text?.trim();

    if (query) {
      const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const or: Record<string, unknown>[] = [
        { status: { $regex: escaped, $options: 'i' } },
      ];
      if (/^\d+$/.test(query)) {
        const value = Number(query);
        or.push(
          { maxMembers: value },
          { maxOfficers: value },
          { nameMinLength: value },
          { nameMaxLength: value },
          { tagMinLength: value },
          { tagMaxLength: value },
          { emblemIds: value },
        );
      }
      filter.$or = or;
    }

    const [data, total] = await Promise.all([
      this.configModel
        .find(filter)
        .sort({ updatedAt: -1 })
        .skip(page * limit)
        .limit(limit)
        .lean(),
      this.configModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async updateById(
    id: string,
    patch: Partial<CrewConfig>,
  ): Promise<MongoEntity<CrewConfig> | null> {
    return this.configModel.findByIdAndUpdate(id, patch, { new: true }).lean();
  }

  async deactivateOthers(exceptId: string): Promise<void> {
    await this.configModel.updateMany(
      {
        _id: { $ne: new Types.ObjectId(exceptId) },
        status: CrewConfigStatus.ACTIVE,
      },
      { status: CrewConfigStatus.INACTIVE },
    );
  }

  async deleteById(id: string): Promise<MongoEntity<CrewConfig> | null> {
    return this.configModel.findByIdAndDelete(id).lean();
  }
}
