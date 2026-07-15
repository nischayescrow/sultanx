import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model, Types } from 'mongoose';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import {
  MatchPlayerData,
  MatchPlayerDataDocument,
  RoomType,
} from '../schemas/match-players-data.schema';
import { MatchPlayerDataPayload } from '../types/match-player-data.types';

interface MatchPlayerDataListResult {
  data: MongoEntity<MatchPlayerData>[];
  total: number;
}

@Injectable()
export class MatchPlayerDataRepository {
  constructor(
    @InjectModel(MatchPlayerData.name)
    private readonly matchPlayerDataModel: Model<MatchPlayerDataDocument>,
  ) {}

  async create(
    data: MatchPlayerDataPayload,
  ): Promise<MatchPlayerDataDocument> {
    return new this.matchPlayerDataModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match player data id!');
    }

    const query = this.matchPlayerDataModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const playerData = await query.lean();

    if (!playerData) {
      throw new NotFoundException('Match player data not found!');
    }

    return playerData;
  }

  async findByUserId(
    userId: string,
    roomType: RoomType = RoomType.ONLINE_ROOM,
    gameModeId: string,
    limit = 50,
    page = 1,
    all = false,
    projection?: MongoProjection,
  ): Promise<MatchPlayerDataListResult> {
    if (all) {
      const query = this.matchPlayerDataModel
        .find({})
        .sort({ createdAt: -1, _id: -1 });

      if (projection) {
        query.select(projection);
      }

      const [data, total] = await Promise.all([
        query.lean(),
        this.matchPlayerDataModel.countDocuments({}),
      ]);

      return { data, total };
    }

    if (!isValidObjectId(userId) || !isValidObjectId(gameModeId)) {
      throw new BadRequestException('Invalid user id or game mode id!');
    }

    const skip = (page - 1) * limit;

    const results = await this.matchPlayerDataModel.aggregate([
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      { $unwind: '$mt' },
      {
        $match: {
          userId: new Types.ObjectId(userId),
          roomType: Number(roomType),
          'mt.gameMode': new Types.ObjectId(gameModeId),
        },
      },
      { $sort: { createdAt: -1, _id: -1 } },
      { $skip: skip },
      { $limit: limit },
    ]);

    return {
      total: results.length,
      data: results,
    };
  }

  async findByUserIdAll(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const query = this.matchPlayerDataModel
      .find({ userId })
      .sort({ createdAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findByUserIdAndModeId(
    userId: string,
    gameMode: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    if (!isValidObjectId(userId) || !isValidObjectId(gameMode)) {
      throw new BadRequestException('Invalid user id or game mode id!');
    }

    return this.matchPlayerDataModel.aggregate([
      { $match: { userId: new Types.ObjectId(userId) } },
      {
        $lookup: {
          from: 'match-history',
          localField: 'matchId',
          foreignField: '_id',
          as: 'mt',
        },
      },
      { $unwind: '$mt' },
      { $match: { 'mt.gameMode': new Types.ObjectId(gameMode) } },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $project: !projection
          ? { mt: 0 }
          : {
              mt: 0,
              ...projection,
            },
      },
    ]);
  }

  async findByUserIdAndMatchId(
    userId: string,
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData> | null> {
    if (!isValidObjectId(userId) || !isValidObjectId(matchId)) {
      throw new BadRequestException('Invalid user id or match id!');
    }

    const query = this.matchPlayerDataModel
      .findOne({ userId, matchId })
      .sort({ createdAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findByMatchId(
    matchId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MatchPlayerData>[]> {
    if (!isValidObjectId(matchId)) {
      throw new BadRequestException('Invalid match id!');
    }

    const query = this.matchPlayerDataModel
      .find({ matchId })
      .sort({ createdAt: -1, _id: -1 });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    all = false,
    projection?: MongoProjection,
  ): Promise<MatchPlayerDataListResult> {
    const query = this.matchPlayerDataModel
      .find({})
      .sort({ createdAt: -1, _id: -1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.matchPlayerDataModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<MatchPlayerDataListResult> {
    const or: Record<string, unknown>[] = [];

    if (isValidObjectId(text)) {
      or.push(
        { _id: new Types.ObjectId(text) },
        { userId: new Types.ObjectId(text) },
        { matchId: new Types.ObjectId(text) },
        { carId: new Types.ObjectId(text) },
      );
    }

    const numericText = Number(text);
    if (Number.isInteger(numericText)) {
      or.push(
        { position: numericText },
        { roomType: numericText },
        { dnfReason: numericText },
      );
    }

    if (or.length === 0) {
      return { data: [], total: 0 };
    }

    const searchQuery = { $or: or };
    const query = this.matchPlayerDataModel
      .find(searchQuery)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.matchPlayerDataModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: Partial<MatchPlayerDataPayload>,
  ): Promise<MongoEntity<MatchPlayerData>> {
    const playerData = await this.matchPlayerDataModel
      .findByIdAndUpdate(id, { $set: removeUndefined(data) }, {
        returnDocument: 'after',
      })
      .lean();

    if (!playerData) {
      throw new NotFoundException('Match player data not found!');
    }

    return playerData;
  }

  async deleteById(id: string): Promise<MongoEntity<MatchPlayerData>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid match player data id!');
    }

    const playerData = await this.matchPlayerDataModel
      .findByIdAndDelete(id)
      .lean();

    if (!playerData) {
      throw new NotFoundException('Match player data not found!');
    }

    return playerData;
  }

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.matchPlayerDataModel.deleteMany({ userId });
    return result.deletedCount;
  }
}
