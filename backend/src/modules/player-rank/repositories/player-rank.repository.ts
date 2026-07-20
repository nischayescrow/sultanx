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
  CreatePlayerRankDocDto,
  UpdatePlayerRankDocDto,
} from '../dto/player-rank-doc.dto';
import { PlayerRank, PlayerRankDocument } from '../schemas/player-rank.schema';

interface PlayerRankListResult {
  data: MongoEntity<PlayerRank>[];
  total: number;
}

@Injectable()
export class PlayerRankRepository {
  constructor(
    @InjectModel(PlayerRank.name)
    private readonly playerRankModel: Model<PlayerRankDocument>,
  ) {}

  async create(data: CreatePlayerRankDocDto): Promise<PlayerRankDocument> {
    return new this.playerRankModel(data).save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid player rank id!');
    }

    const query = this.playerRankModel.findById(id);

    if (projection) {
      query.select(projection);
    }

    const playerRank = await query.lean();

    if (!playerRank) {
      throwNotFoundException('Player rank not found!', id);
    }

    return playerRank;
  }

  async findByRankNo(
    rank: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerRank> | null> {
    const query = this.playerRankModel.findOne({ rank });

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<PlayerRankListResult> {
    const query = this.playerRankModel.find({}).sort({ rank: 1, _id: 1 });

    if (!all) {
      query.limit(limit).skip(page * limit);
    }

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.playerRankModel.countDocuments({}),
    ]);

    return { data, total };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<PlayerRankListResult> {
    const escapedText = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const numericRank = Number(text);
    const searchQuery = isValidObjectId(text)
      ? { _id: new Types.ObjectId(text) }
      : Number.isFinite(numericRank)
        ? {
            $or: [
              { rank: numericRank },
              { 'displayName.en': { $regex: escapedText, $options: 'i' } },
            ],
          }
        : { 'displayName.en': { $regex: escapedText, $options: 'i' } };

    const query = this.playerRankModel
      .find(searchQuery)
      .sort({ rank: 1, _id: 1 })
      .limit(limit)
      .skip(page * limit);

    if (projection) {
      query.select(projection);
    }

    const [data, total] = await Promise.all([
      query.lean(),
      this.playerRankModel.countDocuments(searchQuery),
    ]);

    return { data, total };
  }

  async update(
    id: string,
    data: UpdatePlayerRankDocDto,
  ): Promise<MongoEntity<PlayerRank>> {
    const playerRank = await this.playerRankModel
      .findByIdAndUpdate(
        id,
        {
          $set: removeUndefined(data),
        },
        { returnDocument: 'after' },
      )
      .lean();

    if (!playerRank) {
      throwNotFoundException('Player rank not found!', id);
    }

    return playerRank;
  }

  async findNamesByRewardId(rewardId: string): Promise<string[]> {
    if (!isValidObjectId(rewardId)) return [];

    const playerRanks = await this.playerRankModel
      .find({ rewardId: new Types.ObjectId(rewardId) })
      .select('displayName.en')
      .lean();

    return playerRanks
      .map((playerRank) => playerRank.displayName?.en)
      .filter((name): name is string => Boolean(name));
  }

  async deleteById(id: string): Promise<MongoEntity<PlayerRank>> {
    if (!isValidObjectId(id)) {
      throw new BadRequestException('Invalid player rank id!');
    }

    const playerRank = await this.playerRankModel.findByIdAndDelete(id).lean();

    if (!playerRank) {
      throwNotFoundException('Player rank not found!', id);
    }

    return playerRank;
  }
}
