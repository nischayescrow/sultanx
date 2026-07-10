import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, isValidObjectId, Model, Types } from 'mongoose';
import {
  GameMode,
  GameModeDocument,
  GameModeStatus,
} from '../schemas/gameMode.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class GameModeRepository {
  constructor(
    @InjectModel(GameMode.name)
    private gameModeModel: Model<GameModeDocument>,
  ) {}

  async create(data: Partial<GameModeDocument>): Promise<GameModeDocument> {
    const gameMode = new this.gameModeModel(data);
    return await gameMode.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameMode>> {
    const query = this.gameModeModel.findOne({
      _id: id,
    });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Game mode do not found!');
    }

    return findDoc;
  }

  async findAll(
    limit: number,
    page: number,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameMode>[];
    total: number;
  }> {
    const skip = page * limit;

    const totalModes = await this.gameModeModel.countDocuments({});

    const query = this.gameModeModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
      total: totalModes,
    };
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<GameMode>[]; total: number }> {
    let findQuery: Record<string, any> = {};

    if (isValidObjectId(text)) {
      findQuery = { _id: new Types.ObjectId(text) };
    } else {
      findQuery = {
        $or: [
          { name: { $regex: text, $options: 'i' } },
          { identity: { $regex: text, $options: 'i' } },
          { purpose: { $regex: text, $options: 'i' } },
          { map: { $regex: text, $options: 'i' } },
        ],
      };
    }

    const skip = page * limit;
    const totalModes = await this.gameModeModel.countDocuments(findQuery);

    const query = this.gameModeModel
      .find(findQuery)
      .limit(limit)
      .skip(skip)
      .lean();

    if (projection) {
      query.select(projection);
    }

    const findDocs = await query.lean();

    return {
      data: findDocs,
      total: totalModes,
    };
  }

  async update(
    id: string,
    data: Partial<GameModeDocument>,
  ): Promise<GameModeDocument | null> {
    data = removeUndefined(data);

    const updated = await this.gameModeModel.findByIdAndUpdate(
      id,
      { $set: data },
      {
        returnDocument: 'after',
      },
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Game mode!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<GameModeDocument | null> {
    const deleted = await this.gameModeModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Game mode!',
      );
    }

    return deleted;
  }
}
