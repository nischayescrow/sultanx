import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  GameDataTrxn,
  GameDataTrxnDocument,
} from '../schemas/game-data-transaction.schema';
import {
  CreateGameDataTrxnDto,
  UpdateGameDataTrxnDto,
} from '../dto/game-data-transaction.dto';

@Injectable()
export class GameDataTrxnRepository {
  constructor(
    @InjectModel(GameDataTrxn.name)
    private gameDataTrxnModel: Model<GameDataTrxnDocument>,
  ) {}

  async create(data: CreateGameDataTrxnDto): Promise<GameDataTrxnDocument> {
    const doc = new this.gameDataTrxnModel(data);
    return await doc.save();
  }

  async findById(id: string): Promise<GameDataTrxnDocument> {
    const findDoc = await this.gameDataTrxnModel.findOne({ _id: id });

    if (!findDoc) {
      throw new BadRequestException('Game Data transaction do not found!');
    }

    return findDoc;
  }

  async findByUserId(
    user_id: string,
    cycle_id?: string,
  ): Promise<GameDataTrxnDocument[]> {
    const query = !cycle_id ? { user_id } : { user_id, cycle_id };

    const findDocs = await this.gameDataTrxnModel.find(query);

    return findDocs;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
  ): Promise<{
    data: GameDataTrxnDocument[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataTrxnModel.countDocuments({});

    const data = await this.gameDataTrxnModel.find({}).limit(limit).skip(skip);

    return {
      data,
      total: total,
    };
  }

  async update(
    id: string,
    data: UpdateGameDataTrxnDto,
  ): Promise<GameDataTrxnDocument> {
    const updated = await this.gameDataTrxnModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating Game data trxn.!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<GameDataTrxnDocument> {
    const deleted = await this.gameDataTrxnModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Game data trxn.!',
      );
    }

    return deleted;
  }
}
