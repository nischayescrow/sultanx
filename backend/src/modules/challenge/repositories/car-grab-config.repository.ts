import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { throwNotFoundException } from '@/utils/notFoundException';
import { removeUndefined } from '@/utils/helperFunctions';
import { MongoEntity } from '@/types/common.type';
import {
  CarGrabConfig,
  CarGrabConfigDocument,
  CarGrabConfigStatus,
} from '../schemas/car-grab-config.schema';
import { CarGrabConfigPayload } from '../types/car-grab-config.type';

interface CarGrabConfigListResult {
  data: MongoEntity<CarGrabConfig>[];
  total: number;
}

@Injectable()
export class CarGrabConfigRepository {
  constructor(
    @InjectModel(CarGrabConfig.name)
    private readonly carGrabConfigModel: Model<CarGrabConfigDocument>,
  ) {}

  async findById(id: string): Promise<MongoEntity<CarGrabConfig>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }

    const doc = await this.carGrabConfigModel.findById(id).lean();
    if (!doc) throwNotFoundException('Car grab config not found!', id);
    return doc;
  }

  /** Marks every other active config for this game mode inactive. */
  async deactivateOthers(gameModeId: string, exceptId?: string): Promise<void> {
    if (!isValidObjectId(gameModeId)) return;

    const filter: Record<string, unknown> = {
      gameMode: new Types.ObjectId(gameModeId),
      status: CarGrabConfigStatus.ACTIVE,
    };
    if (exceptId && isValidObjectId(exceptId)) {
      filter._id = { $ne: new Types.ObjectId(exceptId) };
    }

    await this.carGrabConfigModel.updateMany(filter, {
      $set: { status: CarGrabConfigStatus.INACTIVE },
    });
  }

  async findByGameModeAndVersion(
    gameModeId: string,
    configVersion: number,
  ): Promise<MongoEntity<CarGrabConfig> | null> {
    if (!isValidObjectId(gameModeId)) return null;
    return this.carGrabConfigModel
      .findOne({
        gameMode: new Types.ObjectId(gameModeId),
        configVersion,
      })
      .lean();
  }

  async findAll(limit = 10, page = 0): Promise<CarGrabConfigListResult> {
    const query = this.carGrabConfigModel
      .find({})
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    const [data, total] = await Promise.all([
      query.lean(),
      this.carGrabConfigModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<CarGrabConfigListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const or: Record<string, unknown>[] = [
      { 'announcementText.en': { $regex: escapedText, $options: 'i' } },
      { 'stack.sourceId': { $regex: escapedText, $options: 'i' } },
    ];

    if (isValidObjectId(text)) {
      const objectId = new Types.ObjectId(text);
      or.push({ _id: objectId }, { gameMode: objectId });
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      or.push({ configVersion: numericText });
    }

    const statusMatch = Object.values(CarGrabConfigStatus).find(
      (status) => status.toLowerCase() === text.toLowerCase(),
    );
    if (statusMatch) or.push({ status: statusMatch });

    const filter = { $or: or };
    const query = this.carGrabConfigModel
      .find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    const [data, total] = await Promise.all([
      query.lean(),
      this.carGrabConfigModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async create(data: CarGrabConfigPayload): Promise<CarGrabConfigDocument> {
    try {
      return await new this.carGrabConfigModel({
        ...data,
        gameMode: new Types.ObjectId(data.gameMode),
      }).save();
    } catch (error) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async update(
    id: string,
    data: Partial<CarGrabConfigPayload>,
  ): Promise<MongoEntity<CarGrabConfig>> {
    try {
      const { gameMode, ...rest } = removeUndefined(data);
      const updatePayload: Record<string, unknown> = { ...rest };
      if (gameMode !== undefined) {
        updatePayload.gameMode = new Types.ObjectId(String(gameMode));
      }

      const updated = await this.carGrabConfigModel
        .findByIdAndUpdate(
          id,
          { $set: updatePayload },
          { returnDocument: 'after' },
        )
        .lean();

      if (!updated) throwNotFoundException('Car grab config not found!', id);
      return updated;
    } catch (error) {
      this.handleDuplicate(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<boolean> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid car grab config id!');
    }

    const result = await this.carGrabConfigModel.deleteOne({ _id: id });
    if (!result.deletedCount) {
      throwNotFoundException('Car grab config not found!', id);
    }
    return true;
  }

  private handleDuplicate(error: unknown): void {
    if (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 11000
    ) {
      throw new BadRequestException(
        'A car grab config already exists for this game mode and version!',
      );
    }
  }

  async existsByGameMode(gameModeId: string): Promise<boolean> {
    return !!(await this.carGrabConfigModel.exists({
      gameMode: new Types.ObjectId(gameModeId),
    }));
  }
}
