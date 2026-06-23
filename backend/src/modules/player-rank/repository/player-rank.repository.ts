import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model, Types } from 'mongoose';
import { PlayerRank, PlayerRankDocument } from '../schemas/player-rank.schema';

@Injectable()
export class PlayerRankRepository {
  constructor(
    @InjectModel(PlayerRank.name)
    private plRankModel: Model<PlayerRankDocument>,
  ) {}

  async findById(id: string): Promise<PlayerRankDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid Rank document id!');
    }

    // console.log('findById: ', id);

    const findQuery = {
      _id: id,
    };

    return await this.plRankModel.findOne(findQuery).lean();
  }

  async findByRankNo(no: number): Promise<PlayerRankDocument | null> {
    // console.log('findById: ', id);

    const findQuery = {
      rank: no,
    };

    return await this.plRankModel.findOne(findQuery);
  }
}
