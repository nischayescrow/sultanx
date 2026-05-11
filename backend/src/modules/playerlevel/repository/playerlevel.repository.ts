import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  PlayerLevel,
  PlayerLevelDocument,
  PlayerLevelStatus,
} from '../schemas/playerLevel.schema';

@Injectable()
export class PlayerLevelRepository {
  constructor(
    @InjectModel(PlayerLevel.name)
    private plLevelModel: Model<PlayerLevelDocument>,
  ) {}
  async findById(
    id: string,
    all: boolean = false,
  ): Promise<PlayerLevelDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid Player level user id!');
    }

    // console.log('findById: ', id);

    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          status: PlayerLevelStatus.ACTIVE,
        };

    return await this.plLevelModel.findOne(findQuery);
  }

  async findByLevelNo(
    no: number,
    all: boolean = false,
  ): Promise<PlayerLevelDocument | null> {
    // console.log('findById: ', id);

    const findQuery = all
      ? {
          level: no,
        }
      : {
          level: no,
          status: PlayerLevelStatus.ACTIVE,
        };

    return await this.plLevelModel.findOne(findQuery);
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: PlayerLevelDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const playerLevels = await this.plLevelModel
      .find({})
      .limit(limit)
      .skip(skip);
    const totalPlLevels = await this.plLevelModel.countDocuments({});

    return {
      data: playerLevels,
      total: totalPlLevels,
    };
  }
}
