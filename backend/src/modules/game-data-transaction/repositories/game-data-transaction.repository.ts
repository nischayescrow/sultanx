import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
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
import { MongoEntity, MongoProjection } from '@/types/common.type';

@Injectable()
export class GameDataTrxnRepository {
  constructor(
    @InjectModel(GameDataTrxn.name)
    private gameDataTrxnModel: Model<GameDataTrxnDocument>,
  ) {}

  async create(
    data: CreateGameDataTrxnDto & { _id?: string },
  ): Promise<GameDataTrxnDocument> {
    const doc = new this.gameDataTrxnModel(data);
    return await doc.save();
  }

  async findDocumentById(id: string): Promise<GameDataTrxnDocument | null> {
    return this.gameDataTrxnModel.findById(id);
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>> {
    const query = this.gameDataTrxnModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      console.log('Game Data transaction do not found!', id);
      throw new NotFoundException('Game Data transaction do not found!');
    }

    return findDoc;
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<GameDataTrxn>[]> {
    const query = this.gameDataTrxnModel.find({ userId });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return findDoc;
  }

  async findAll(
    limit: number = 10,
    page: number = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<GameDataTrxn>[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.gameDataTrxnModel.countDocuments({});

    const query = this.gameDataTrxnModel.find({}).limit(limit).skip(skip);

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    return {
      data: findDoc,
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

  async deleteByUserId(userId: string) {
    return await this.gameDataTrxnModel.deleteMany({
      userId,
    });
  }
}
