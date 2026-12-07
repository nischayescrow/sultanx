import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { escapeRegex, removeUndefined } from '@/utils/helperFunctions';
import { throwNotFoundException } from '@/utils/notFoundException';
import {
  CreateMissionDocDto,
  UpdateMissionDocDto,
} from '../dto/missionDoc.dto';
import { Mission, MissionDocument } from '../schemas/mission.schema';
import {
  MissionDifficulty,
  MissionMatchType,
  MissionMode,
  MissionTaskType,
  MissionType,
} from '../types/mission.type';

export type MissionSearchFilters = {
  text?: string;
  seasonId?: number;
  type?: MissionType;
  taskType?: MissionTaskType;
  mode?: MissionMode;
  difficulty?: MissionDifficulty;
  isActive?: boolean;
};

@Injectable()
export class MissionRepository {
  constructor(
    @InjectModel(Mission.name)
    private readonly missionModel: Model<MissionDocument>,
  ) {}

  async create(data: CreateMissionDocDto): Promise<MissionDocument> {
    const doc = new this.missionModel({
      ...data,
      rewardId: new Types.ObjectId(String(data.rewardId)),
    });
    return doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<Mission>> {
    const query = this.missionModel.findById(id);
    if (projection) query.select(projection);
    const findDoc = await query.lean();
    if (!findDoc) {
      throwNotFoundException('Mission not found!', id);
    }
    return findDoc;
  }

  async findBySeasonAndMissionId(
    seasonId: number,
    missionId: number,
  ): Promise<MongoEntity<Mission> | null> {
    return this.missionModel.findOne({ seasonId, missionId }).lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Mission>[]; total: number }> {
    const skip = page * limit;
    const query = this.missionModel
      .find({})
      .sort({ seasonId: -1, missionId: 1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [total, data] = await Promise.all([
      this.missionModel.countDocuments({}),
      query.lean(),
    ]);

    return { data, total };
  }

  async search(
    filters: MissionSearchFilters = {},
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Mission>[]; total: number }> {
    const skip = page * limit;
    const and: Record<string, unknown>[] = [];
    const text = filters.text?.trim();

    if (text) {
      const or: Record<string, unknown>[] = [
        { 'missionText.en': { $regex: escapeRegex(text), $options: 'i' } },
      ];

      if (Types.ObjectId.isValid(text)) {
        or.push(
          { _id: new Types.ObjectId(text) },
          { rewardId: new Types.ObjectId(text) },
        );
      }

      const asNumber = Number(text);
      if (!Number.isNaN(asNumber) && text !== '') {
        or.push({ missionId: asNumber }, { seasonId: asNumber });
      }

      const typeMatch = Object.values(MissionType).find(
        (value) => value.toLowerCase() === text.toLowerCase(),
      );
      if (typeMatch) or.push({ type: typeMatch });

      const taskMatch = Object.values(MissionTaskType).find(
        (value) => value.toLowerCase() === text.toLowerCase(),
      );
      if (taskMatch) or.push({ taskType: taskMatch });

      const modeMatch = Object.values(MissionMode).find(
        (value) => value.toLowerCase() === text.toLowerCase(),
      );
      if (modeMatch) or.push({ mode: modeMatch });

      const matchTypeMatch = Object.values(MissionMatchType).find(
        (value) => value.toLowerCase() === text.toLowerCase(),
      );
      if (matchTypeMatch) or.push({ matchType: matchTypeMatch });

      const difficultyMatch = Object.values(MissionDifficulty).find(
        (value) => value.toLowerCase() === text.toLowerCase(),
      );
      if (difficultyMatch) or.push({ difficulty: difficultyMatch });

      if (text.toLowerCase() === 'active' || text.toLowerCase() === 'true') {
        or.push({ isActive: true });
      }
      if (text.toLowerCase() === 'inactive' || text.toLowerCase() === 'false') {
        or.push({ isActive: false });
      }

      and.push({ $or: or });
    }

    if (filters.seasonId !== undefined) {
      and.push({ seasonId: filters.seasonId });
    }
    if (filters.type !== undefined) {
      and.push({ type: filters.type });
    }
    if (filters.taskType !== undefined) {
      and.push({ taskType: filters.taskType });
    }
    if (filters.mode !== undefined) {
      and.push({ mode: filters.mode });
    }
    if (filters.difficulty !== undefined) {
      and.push({ difficulty: filters.difficulty });
    }
    if (filters.isActive !== undefined) {
      and.push({ isActive: filters.isActive });
    }

    const filter = and.length > 0 ? { $and: and } : {};
    const query = this.missionModel
      .find(filter)
      .sort({ seasonId: -1, missionId: 1 })
      .limit(limit)
      .skip(skip);
    if (projection) query.select(projection);

    const [data, total] = await Promise.all([
      query.lean(),
      this.missionModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: UpdateMissionDocDto,
  ): Promise<MissionDocument> {
    const { rewardId, ...rest } = removeUndefined(data);
    const updatePayload: Record<string, unknown> = { ...rest };
    if (rewardId !== undefined) {
      updatePayload.rewardId = new Types.ObjectId(String(rewardId));
    }

    const updated = await this.missionModel.findByIdAndUpdate(
      id,
      { $set: updatePayload },
      { returnDocument: 'after' },
    );
    if (!updated) {
      throwNotFoundException('Mission not found!', id);
    }
    return updated;
  }

  async deleteById(id: string): Promise<MongoEntity<Mission>> {
    const deleted = await this.missionModel.findByIdAndDelete(id).lean();
    if (!deleted) {
      throwNotFoundException('Mission not found!', id);
    }
    return deleted;
  }
}
