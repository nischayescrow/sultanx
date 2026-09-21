import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  GameMode,
  GameModeDocument,
  GameModeStatus,
} from '../schemas/gameMode.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class GameModeRepository {
  constructor(
    @InjectModel(GameMode.name)
    private gameModeModel: Model<GameModeDocument>,
  ) {}

  /** Loads a game mode by Mongo id, active-only unless `all` is true. */
  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          status: GameModeStatus.ACTIVE,
        };

    const query = this.gameModeModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Game mode do not found!', id);
      throw new NotFoundException('Game mode do not found!');
    }

    return findDoc;
  }

  /** Finds a mode by its stable `identity` field. */
  async findByIdentity(
    identity: string,
    all: boolean,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    const findQuery = all
      ? {
          identity,
        }
      : {
          identity,
          status: GameModeStatus.ACTIVE,
        };

    const query = this.gameModeModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Game mode do not found!', identity);
      throw new NotFoundException('Game mode do not found!');
    }

    return findDoc;
  }

  /** Paginated active modes, or full active set when `all` is true. */
  async findAll(
    limit: number,
    page: number,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameMode>[];
    total: number;
  }> {
    const skip = page * limit;

    const totalModes = await this.gameModeModel.countDocuments({
      status: GameModeStatus.ACTIVE,
    });

    const query = all
      ? this.gameModeModel.find({ status: GameModeStatus.ACTIVE })
      : this.gameModeModel
          .find({ status: GameModeStatus.ACTIVE })
          .limit(limit)
          .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: totalModes,
    };
  }
}
