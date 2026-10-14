import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  PlateLeaseRegistry,
  PlateLeaseRegistryDocument,
  PlateLeaseSource,
} from '../schemas/plate-lease-registry.schema';
import { MongoEntity } from '@/types/common.type';

export type UpsertPlateLeaseInput = {
  plateAssetId: number;
  holderUserId: string;
  seasonId: number;
  expiresAt: Date;
  source: PlateLeaseSource;
};

@Injectable()
export class PlateLeaseRegistryRepository {
  constructor(
    @InjectModel(PlateLeaseRegistry.name)
    private readonly leaseModel: Model<PlateLeaseRegistryDocument>,
  ) {}

  async findById(id: string): Promise<MongoEntity<PlateLeaseRegistry> | null> {
    return this.leaseModel.findById(id).lean();
  }

  async findActiveByPlateAssetId(
    plateAssetId: number,
  ): Promise<MongoEntity<PlateLeaseRegistry> | null> {
    return this.leaseModel.findOne({ plateAssetId, isActive: true }).lean();
  }

  async findActiveByHolder(
    userId: string,
  ): Promise<MongoEntity<PlateLeaseRegistry>[]> {
    return this.leaseModel
      .find({ holderUserId: new Types.ObjectId(userId), isActive: true })
      .lean();
  }

  async findExpiredActive(
    asOf: Date = new Date(),
  ): Promise<MongoEntity<PlateLeaseRegistry>[]> {
    return this.leaseModel
      .find({ isActive: true, expiresAt: { $lte: asOf } })
      .lean();
  }

  async findAll(
    limit = 10,
    page = 0,
    activeOnly = false,
  ): Promise<{ data: MongoEntity<PlateLeaseRegistry>[]; total: number }> {
    const filter = activeOnly ? { isActive: true } : {};
    const skip = page * limit;

    const [data, total] = await Promise.all([
      this.leaseModel
        .find(filter)
        .sort({ updatedAt: -1 })
        .limit(limit)
        .skip(skip)
        .lean(),
      this.leaseModel.countDocuments(filter),
    ]);

    return { data, total };
  }

  async upsertActive(
    input: UpsertPlateLeaseInput,
  ): Promise<PlateLeaseRegistryDocument> {
    return this.leaseModel.findOneAndUpdate(
      { plateAssetId: input.plateAssetId },
      {
        $set: {
          holderUserId: input.holderUserId,
          seasonId: input.seasonId,
          expiresAt: input.expiresAt,
          source: input.source,
          isActive: true,
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  }

  async deactivate(
    plateAssetId: number,
  ): Promise<MongoEntity<PlateLeaseRegistry> | null> {
    return this.leaseModel
      .findOneAndUpdate(
        { plateAssetId, isActive: true },
        { $set: { isActive: false } },
        { returnDocument: 'after' },
      )
      .lean();
  }
}
