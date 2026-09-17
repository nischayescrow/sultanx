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

  /** Inserts a game-data transaction document (optional preset `_id` for idempotency). */
  async create(
    data: CreateGameDataTrxnDto & { _id?: string },
  ): Promise<GameDataTrxnDocument> {
    const doc = new this.gameDataTrxnModel(data);
    return await doc.save();
  }

  /** Returns a hydrated Mongoose document when checking idempotent inserts. */
  async findDocumentById(id: string): Promise<GameDataTrxnDocument | null> {
    return this.gameDataTrxnModel.findById(id);
  }

  /** Loads a lean transaction by id; throws if not found. */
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

  /** Lists all transactions for a user. */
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

  /** Paginated listing of all transaction documents. */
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

  /** Patches fields on an existing transaction. */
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

  /** Deletes a transaction document by id. */
  async delete(id: string): Promise<GameDataTrxnDocument> {
    const deleted = await this.gameDataTrxnModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting Game data trxn.!',
      );
    }

    return deleted;
  }

  /** Deletes every transaction belonging to a user. */
  async deleteByUserId(userId: string) {
    return await this.gameDataTrxnModel.deleteMany({
      userId,
    });
  }
}
