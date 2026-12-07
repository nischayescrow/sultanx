import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  GameMode,
  GameModeDocument,
  GameModeStatus,
} from '../schemas/gameMode.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { GameModeCode } from '../types/game-mode-code';

@Injectable()
export class GameModeRepository {
  private readonly logger = new Logger(GameModeRepository.name);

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
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Game mode id is invalid: "${id}"`);
      throw new NotFoundException('Game mode not found!');
    }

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
      this.logger.warn(`Game mode not found for id=${id}`);
      throw new NotFoundException('Game mode not found!');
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
      this.logger.warn(`Game mode not found for identity=${identity}`);
      throw new NotFoundException('Game mode not found!');
    }

    return findDoc;
  }

  /** Finds a mode by canonical `code`; null when no document carries it. */
  async findOneByCode(
    code: GameModeCode,
    all: boolean,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode> | null> {
    const findQuery = all ? { code } : { code, status: GameModeStatus.ACTIVE };

    const query = this.gameModeModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    return query.lean();
  }

  /**
   * Full catalog list (no pagination).
   * `all=false` → active only; `all=true` → every status (active + inactive + deleted).
   */
  async findAll(
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameMode>[];
    total: number;
  }> {
    const filter = all ? {} : { status: GameModeStatus.ACTIVE };

    const query = this.gameModeModel.find(filter).sort({ createdAt: 1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: findDoc.length,
    };
  }
}
