import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isObjectIdOrHexString, isValidObjectId, Model, Types } from 'mongoose';
import { GameMode, GameModeDocument } from './schemas/gameMode.schema';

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

  async findById(id: string): Promise<GameModeDocument | null> {
    const isObjectId = isObjectIdOrHexString(id);

    if (!isObjectId) {
      throw new BadRequestException('Invalid user id!');
    }

    // console.log('findById: ', id);

    return await this.gameModeModel.findOne({ _id: id });
  }

  async findByName(name: string): Promise<GameModeDocument[] | null> {
    return await this.gameModeModel.find({
      name: {
        en: name,
      },
    });
  }

  async search(
    text: string,
    limit: number = 10,
    page: number = 0,
  ): Promise<{ modes: GameModeDocument[]; total: number }> {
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

    return {
      modes: await this.gameModeModel.find(findQuery).limit(limit).skip(skip),
      total: totalModes,
    };
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    all: boolean = false,
  ): Promise<{
    modes: GameModeDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const totalModes = await this.gameModeModel.countDocuments({});

    const modes = all
      ? await this.gameModeModel.find({})
      : await this.gameModeModel.find({}).limit(limit).skip(skip);

    return {
      modes,
      total: totalModes,
    };
  }

  async update(
    id: string,
    data: Partial<GameModeDocument>,
  ): Promise<GameModeDocument | null> {
    return await this.gameModeModel.findByIdAndUpdate(id, data);
  }

  async delete(id: string): Promise<GameModeDocument | null> {
    return await this.gameModeModel.findByIdAndDelete(id);
  }
}
