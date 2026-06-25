import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, Model } from 'mongoose';
import {
  PlayerLevel,
  PlayerLevelDocument,
  PlayerLevelStatus,
} from '../schemas/playerLevel.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class PlayerLevelRepository {
  constructor(
    @InjectModel(PlayerLevel.name)
    private plLevelModel: Model<PlayerLevelDocument>,
  ) {}
  async findById(
    id: string,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const findQuery = all
      ? {
          _id: id,
        }
      : {
          _id: id,
          status: PlayerLevelStatus.ACTIVE,
        };

    const query = this.plLevelModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  async findByLevelNo(
    level: number,
    all: boolean = false,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>> {
    const findQuery = all
      ? {
          level,
        }
      : {
          level,
          status: PlayerLevelStatus.ACTIVE,
        };

    const query = this.plLevelModel.findOne(findQuery);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Level do not found!');
    }

    return findDoc;
  }

  async findAll(
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerLevel>[]> {
    const query = this.plLevelModel.find({}).sort({ level: 1 });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }
}
