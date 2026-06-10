import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, isValidObjectId, Model, Types } from 'mongoose';
import { PlayerRank, PlayerRankDocument } from '../schemas/player-rank.schema';
import { PlayerRankPayloadType } from '../types/player-rank.type';

@Injectable()
export class PlayerRankRepository {
  constructor(
    @InjectModel(PlayerRank.name)
    private plRankModel: Model<PlayerRankDocument>,
  ) {}

  async create(data: Partial<PlayerRankDocument>): Promise<PlayerRankDocument> {
    const playerLevel = new this.plRankModel(data);
    return await playerLevel.save();
  }

  async findById(id: string): Promise<PlayerRankDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid Rank document id!');
    }

    // console.log('findById: ', id);

    const findQuery = {
      _id: id,
    };

    return await this.plRankModel.findOne(findQuery);
  }

  async findByRankNo(no: number): Promise<PlayerRankDocument | null> {
    // console.log('findById: ', id);

    const findQuery = {
      rank: no,
    };

    return await this.plRankModel.findOne(findQuery);
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ data: PlayerRankDocument[]; total: number }> {
    const skip = page * limit;

    let findQuery: Record<string, any> = {};

    if (isValidObjectId(text)) {
      findQuery = { _id: new Types.ObjectId(text) };
    } else {
      findQuery = { displayName: { $regex: text, $options: 'i' } };
    }

    const playerRanks = await this.plRankModel
      .find(findQuery)
      .limit(limit)
      .skip(skip);

    const totalPlRanks = await this.plRankModel.countDocuments(findQuery);

    return {
      data: playerRanks,
      total: totalPlRanks,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: PlayerRankDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const playerRanks = await this.plRankModel.find({}).limit(limit).skip(skip);

    const totalPlRanks = await this.plRankModel.countDocuments({});

    return {
      data: playerRanks,
      total: totalPlRanks,
    };
  }

  async update(
    id: string,
    data: Partial<PlayerRankPayloadType>,
  ): Promise<PlayerRankDocument | null> {
    return await this.plRankModel.findByIdAndUpdate(id, data);
  }

  async delete(id: string): Promise<PlayerRankDocument | null> {
    return await this.plRankModel.findByIdAndDelete(id);
  }
}
