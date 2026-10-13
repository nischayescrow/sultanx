import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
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

  async findActiveByPlateAssetId(
    plateAssetId: number,
  ): Promise<MongoEntity<PlateLeaseRegistry> | null> {
    return this.leaseModel
      .findOne({ plateAssetId, isActive: true })
      .lean();
  }

  async findExpiredActive(
    asOf: Date = new Date(),
  ): Promise<MongoEntity<PlateLeaseRegistry>[]> {
    return this.leaseModel
      .find({ isActive: true, expiresAt: { $lte: asOf } })
      .lean();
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
