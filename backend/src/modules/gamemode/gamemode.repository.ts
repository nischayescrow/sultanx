import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  GameMode,
  GameModeDocument,
  GameModeStatus,
} from './schemas/gameMode.schema';

@Injectable()
export class GameModeRepository {
  constructor(
    @InjectModel(GameMode.name)
    private gameModeModel: Model<GameModeDocument>,
  ) {}

  async findAll(
    limit: number,
    page: number,
  ): Promise<{
    modes: GameModeDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const modes = await this.gameModeModel
      .find({ status: GameModeStatus.ACTIVE })
      .limit(limit)
      .skip(skip);

    const totalModes = await this.gameModeModel.countDocuments({
      status: GameModeStatus.ACTIVE,
    });

    return {
      modes,
      total: totalModes,
    };
  }
}
