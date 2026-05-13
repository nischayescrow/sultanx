import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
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

  async findById(id: string, all: boolean): Promise<GameModeDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid Game mode id!');
    }

    // console.log('findById: ', id);

    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          status: GameModeStatus.ACTIVE,
        };

    return await this.gameModeModel.findOne(findQuery);
  }

  async findByIdentity(
    identity: string,
    all: boolean,
  ): Promise<GameModeDocument | null> {
    const findQuery = all
      ? {
          identity,
        }
      : {
          identity,
          status: GameModeStatus.ACTIVE,
        };

    return await this.gameModeModel.findOne(findQuery);
  }

  async findAll(
    limit: number,
    page: number,
    all: boolean = false,
  ): Promise<{
    modes: GameModeDocument[];
    total: number;
  }> {
    const skip = page * limit;

    const modes = all
      ? await this.gameModeModel.find({ status: GameModeStatus.ACTIVE })
      : await this.gameModeModel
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
