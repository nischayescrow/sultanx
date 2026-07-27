import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  MissionProgressTransaction,
  MissionProgressTransactionDocument,
} from '../schemas/mission-progress-transaction.schema';
import {
  CreateMissionProgressTransactionDto,
  UpdateMissionProgressTransactionDto,
} from '../dto/mission-progress-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MissionProgressStatus } from '../../mission/types/mission.type';

@Injectable()
export class MissionProgressTransactionRepository {
  constructor(
    @InjectModel(MissionProgressTransaction.name)
    private readonly trxnModel: Model<MissionProgressTransactionDocument>,
  ) {}

  async create(
    data: CreateMissionProgressTransactionDto,
  ): Promise<MissionProgressTransactionDocument> {
    const doc = new this.trxnModel({
      userId: new Types.ObjectId(data.userId),
      seasonId: data.seasonId,
      missionId: data.missionId,
      missionProgressId: new Types.ObjectId(data.missionProgressId),
      rewardId: new Types.ObjectId(data.rewardId),
      status: data.status ?? MissionProgressStatus.COMPLETED,
      completedAt: data.completedAt ?? new Date(),
      claimedAt: data.claimedAt ?? null,
      gameDataTrnxId: data.gameDataTrnxId
        ? new Types.ObjectId(data.gameDataTrnxId)
        : null,
    });
    return await doc.save();
  }

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<MissionProgressTransaction>> {
    const query = this.trxnModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findDoc = await query.lean();

    if (!findDoc) {
      throw new NotFoundException('Mission progress transaction not found!');
    }

    return findDoc;
  }

  async findByUserSeasonMission(
    userId: string,
    seasonId: number,
    missionId: number,
  ): Promise<MongoEntity<MissionProgressTransaction> | null> {
    return this.trxnModel
      .findOne({
        userId: new Types.ObjectId(userId),
        seasonId,
        missionId,
      })
      .lean();
  }

  async findByUserId(
    userId: string,
  ): Promise<MongoEntity<MissionProgressTransaction>[]> {
    return this.trxnModel
      .find({ userId: new Types.ObjectId(userId) })
      .sort({ completedAt: -1 })
      .lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    projection?: MongoProjection,
  ): Promise<{
    data: MongoEntity<MissionProgressTransaction>[];
    total: number;
  }> {
    const skip = page * limit;
    const total = await this.trxnModel.countDocuments({});

    const query = this.trxnModel
      .find({})
      .sort({ completedAt: -1 })
      .limit(limit)
      .skip(skip);

    if (projection) {
      query.select(projection);
    }

    const data = await query.lean();
    return { data, total };
  }

  async update(
    id: string,
    data: UpdateMissionProgressTransactionDto,
  ): Promise<MissionProgressTransactionDocument> {
    const payload: Record<string, unknown> = { ...data };

    if (data.userId) {
      payload.userId = new Types.ObjectId(data.userId);
    }
    if (data.missionProgressId) {
      payload.missionProgressId = new Types.ObjectId(data.missionProgressId);
    }
    if (data.rewardId) {
      payload.rewardId = new Types.ObjectId(data.rewardId);
    }
    if (data.gameDataTrnxId !== undefined) {
      payload.gameDataTrnxId = data.gameDataTrnxId
        ? new Types.ObjectId(data.gameDataTrnxId)
        : null;
    }

    const updated = await this.trxnModel.findByIdAndUpdate(id, payload, {
      returnDocument: 'after',
    });

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while updating mission progress transaction!',
      );
    }

    return updated;
  }

  async markClaimed(
    id: string,
    gameDataTrnxId: string,
    claimedAt: Date,
  ): Promise<MissionProgressTransactionDocument> {
    const updated = await this.trxnModel.findByIdAndUpdate(
      id,
      {
        $set: {
          status: MissionProgressStatus.CLAIMED,
          claimedAt,
          gameDataTrnxId: new Types.ObjectId(gameDataTrnxId),
        },
      },
      { returnDocument: 'after' },
    );

    if (!updated) {
      throw new InternalServerErrorException(
        'Error occured while marking mission progress transaction claimed!',
      );
    }

    return updated;
  }

  async delete(id: string): Promise<MissionProgressTransactionDocument> {
    const deleted = await this.trxnModel.findByIdAndDelete(id);

    if (!deleted) {
      throw new InternalServerErrorException(
        'Error occured while deleting mission progress transaction!',
      );
    }

    return deleted;
  }
}
