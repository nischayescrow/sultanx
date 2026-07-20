import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '../../../types/common.type';
import {
  GameMode,
  GameModeDocument,
  GameModeStatus,
} from '../schemas/gameMode.schema';
import { GameModePayload } from '../types/gamemode.type';
import { removeUndefined } from '@/utils/helperFunctions';

interface GameModeListResult {
  data: MongoEntity<GameMode>[];
  total: number;
}

@Injectable()
export class GameModeRepository {
  constructor(
    @InjectModel(GameMode.name)
    private readonly gameModeModel: Model<GameModeDocument>,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game mode id!');
    }

    const query = this.gameModeModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const gameMode = await query.lean();

    if (!gameMode) {
      throwNotFoundException('Game mode not found!', id);
    }

    return gameMode;
  }

  async findByName(name: string): Promise<MongoEntity<GameMode> | null> {
    return this.gameModeModel
      .findOne({ 'name.en': this.exactRegex(name) })
      .lean();
  }

  async findByIdentity(
    identity: string,
  ): Promise<MongoEntity<GameMode> | null> {
    return this.gameModeModel
      .findOne({ identity: this.exactRegex(identity) })
      .lean();
  }

  async findActiveIds(): Promise<Types.ObjectId[]> {
    const gameModes = await this.gameModeModel
      .find({ status: GameModeStatus.ACTIVE }, { _id: 1 })
      .lean();

    return gameModes.map((gameMode) => gameMode._id);
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<GameModeListResult> {
    const query = this.gameModeModel.find({});

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameModeModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<GameModeListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const searchQuery = isValidObjectId(text)
      ? { _id: new Types.ObjectId(text) }
      : {
          $or: [
            { 'name.en': { $regex: escapedText, $options: 'i' } },
            { identity: { $regex: escapedText, $options: 'i' } },
            { 'purpose.en': { $regex: escapedText, $options: 'i' } },
            { map: { $regex: escapedText, $options: 'i' } },
          ],
        };

    const query = this.gameModeModel
      .find(searchQuery)
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.gameModeModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async create(data: GameModePayload): Promise<GameModeDocument> {
    return new this.gameModeModel(data).save();
  }

  async update(
    id: string,
    data: Partial<GameModePayload>,
  ): Promise<MongoEntity<GameMode>> {
    const gameMode = await this.gameModeModel
      .findByIdAndUpdate(
        id,
        {
          $set: removeUndefined(data),
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!gameMode) {
      throwNotFoundException('Game mode not found!', id);
    }

    return gameMode;
  }

  async deleteById(id: string): Promise<MongoEntity<GameMode>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid game mode id!');
    }

    const gameMode = await this.gameModeModel.findByIdAndDelete(id).lean();

    if (!gameMode) {
      throwNotFoundException('Game mode not found!', id);
    }

    return gameMode;
  }

  private exactRegex(value: string): RegExp {
    const escapedValue = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escapedValue}$`, 'i');
  }
}
