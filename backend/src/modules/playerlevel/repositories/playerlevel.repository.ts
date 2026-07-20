import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  PlayerLevel,
  PlayerLevelDocument,
} from '../schemas/playerLevel.schema';
import { PlayerLevelPayload } from '../types/playerLevel.type';

interface PlayerLevelListResult {
  data: MongoEntity<PlayerLevel>[];
  total: number;
}

@Injectable()
export class PlayerLevelRepository {
  constructor(
    @InjectModel(PlayerLevel.name)
    private readonly playerLevelModel: Model<PlayerLevelDocument>,
  ) {}

  async create(data: PlayerLevelPayload): Promise<PlayerLevelDocument> {
    return new this.playerLevelModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid player level id!');
    }

    const query = this.playerLevelModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const playerLevel = await query.lean();

    if (!playerLevel) {
      throwNotFoundException('Player level not found!', id);
    }

    return playerLevel;
  }

  async findByLevelNo(
    level: number,
  ): Promise<MongoEntity<PlayerLevel> | null> {
    return this.playerLevelModel.findOne({ level }).lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<PlayerLevelListResult> {
    const query = this.playerLevelModel.find({}).sort({ level: 1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.playerLevelModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<PlayerLevelListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const numericLevel = Number(text);
    const searchQuery = isValidObjectId(text)
      ? { _id: new Types.ObjectId(text) }
      : {
          $or: [
            { 'displayName.en': { $regex: escapedText, $options: 'i' } },
            ...(Number.isFinite(numericLevel)
              ? [{ level: numericLevel }]
              : []),
          ],
        };

    const query = this.playerLevelModel
      .find(searchQuery)
      .sort({ level: 1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.playerLevelModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<PlayerLevelPayload>,
  ): Promise<MongoEntity<PlayerLevel>> {
    const playerLevel = await this.playerLevelModel
      .findByIdAndUpdate(
        id,
        { $set: removeUndefined(data) },
        { returnDocument: 'after' },
      )
      .lean();

    if (!playerLevel) {
      throwNotFoundException('Player level not found!', id);
    }

    return playerLevel;
  }

  async findNamesByRewardId(rewardId: string): Promise<string[]> {
    if (!Types.ObjectId.isValid(rewardId)) return [];

    const playerLevels = await this.playerLevelModel
      .find({ rewardId: new Types.ObjectId(rewardId) })
      .select('displayName.en')
      .lean();

    return playerLevels
      .map((playerLevel) => playerLevel.displayName?.en)
      .filter((name): name is string => Boolean(name));
  }

  async deleteById(id: string): Promise<MongoEntity<PlayerLevel>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid player level id!');
    }

    const playerLevel = await this.playerLevelModel
      .findByIdAndDelete(id)
      .lean();

    if (!playerLevel) {
      throwNotFoundException('Player level not found!', id);
    }

    return playerLevel;
  }
}
