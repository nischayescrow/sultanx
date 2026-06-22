import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import { GameData, GameDataDocument } from '../schemas/gameData.schema';

@Injectable()
export class GameDataRepository {
  constructor(
    @InjectModel(GameData.name)
    private gameDataModel: Model<GameDataDocument>,
  ) {}
  async findById(id: string): Promise<GameDataDocument> {
    const findDoc = await this.gameDataModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Game data do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: GameDataDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataModel.countDocuments({});

    const data = await this.gameDataModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }
}
