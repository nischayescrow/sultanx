import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { ClientSession, Model, Types } from 'mongoose';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
  UpdateUserCarConfigDto,
} from '../dto/create-car-config.dto';
import { CarConfig, CarConfigDocument } from '../schema/car-config.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { toDotNotation } from '@/utils/helperFunctions';

function isMongoDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class CarConfigRepository {
  private readonly logger = new Logger(CarConfigRepository.name);

  constructor(
    @InjectModel(CarConfig.name)
    private carConfigModel: Model<CarConfigDocument>,
  ) {}

  /** Inserts a new car theme configuration document. */
  async create(data: CreateCarConfigDto): Promise<CarConfigDocument> {
    const carConfig = new this.carConfigModel(data);
    try {
      return await carConfig.save();
    } catch (error) {
      if (isMongoDuplicateKeyError(error)) {
        throw new ConflictException(
          'Car theme config already exists for this user/car/skin!',
        );
      }
      throw error;
    }
  }

  /** Loads a car config by Mongo id. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Car config id is invalid: "${id}"`);
      throw new NotFoundException('Car config not found!');
    }

    const query = this.carConfigModel.findOne({ _id: id });

    if (projection) {
      query.select(projection);
    }

    const findConfig = await query.lean();

    if (!findConfig) {
      this.logger.warn(`Car config not found for id=${id}`);
      throw new NotFoundException('Car config not found!');
    }

    return findConfig;
  }

  /** Loads one theme config by user + car + skin (Mongo, no cache). */
  async findByUserCarSkin(
    userId: string,
    carAssetId: number,
    skinAssetId: number,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig> | null> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(
        `Car config userId is invalid on findByUserCarSkin: "${userId}"`,
      );
      return null;
    }

    const query = this.carConfigModel.findOne({
      userId,
      carAssetId,
      skinAssetId,
    });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Returns every theme config for a user, oldest first. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<CarConfig>[]> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(`Car config userId is invalid: "${userId}"`);
      throw new NotFoundException('Car config not found!');
    }

    const query = this.carConfigModel
      .find({
        userId,
      })
      .sort({ createdAt: 1 });

    if (projection) {
      query.select(projection);
    }

    return await query.lean();
  }

  /** Patches loadout fields using dot notation for nested updates. */
  async updateById(
    id: string,
    data: Partial<UpdateCarConfigDto | UpdateUserCarConfigDto>,
  ): Promise<CarConfigDocument> {
    if (!id || !Types.ObjectId.isValid(id)) {
      this.logger.warn(`Car config id is invalid on update: "${id}"`);
      throw new NotFoundException('Car config not found!');
    }

    data = toDotNotation(data);

    const updated = await this.carConfigModel.findByIdAndUpdate(id, data, {
      returnDocument: 'after',
      runValidators: true,
    });

    if (!updated) {
      this.logger.warn(`Car config not found while updating id=${id}`);
      throw new NotFoundException('Car config not found!');
    }

    return updated;
  }

  /**
   * M17 purchase grant: the bought car's theme config inside the purchase
   * transaction. False when the (user, car, skin) row already exists.
   */
  async createInSession(
    data: CreateCarConfigDto,
    session: ClientSession | null,
  ): Promise<boolean> {
    const exists = await this.carConfigModel
      .exists({
        userId: data.userId,
        carAssetId: data.carAssetId,
        skinAssetId: data.skinAssetId,
      })
      .session(session);
    if (exists) return false;
    await this.carConfigModel.create([data], {
      session: session ?? undefined,
    });
    return true;
  }

  /** G07: a rented / test-driven car's config goes with it (Car Trial #8). */
  async deleteOne(
    userId: string,
    carAssetId: number,
    skinAssetId: number,
  ): Promise<boolean> {
    const res = await this.carConfigModel.deleteOne({
      userId,
      carAssetId,
      skinAssetId,
    });
    return res.deletedCount > 0;
  }

  /**
   * G07: a rented car's kit item left on another car (it leaves the account
   * at expiry): that slot is emptied (null, BF9); decals leave their zone.
   */
  async clearItems(
    userId: string,
    slot: string,
    assetIds: readonly number[],
  ): Promise<number> {
    if (!assetIds.length) return 0;
    const res =
      slot === 'eqpDecals'
        ? await this.carConfigModel.updateMany(
            { userId, 'eqpDecals.decalAssetId': { $in: [...assetIds] } },
            { $pull: { eqpDecals: { decalAssetId: { $in: [...assetIds] } } } },
          )
        : await this.carConfigModel.updateMany(
            { userId, [slot]: { $in: [...assetIds] } },
            { $set: { [slot]: null } },
          );
    return res.modifiedCount;
  }

  /** Deletes all car configs belonging to a user. */
  async deleteByUserId(userId: string): Promise<void> {
    if (!userId || !Types.ObjectId.isValid(userId)) {
      this.logger.warn(`Car config userId is invalid on delete: "${userId}"`);
      return;
    }

    await this.carConfigModel.deleteMany({ userId });
  }

  /** Clears eqpPlateNumber wherever it matches (returns modified count). */
  async clearPlateEquip(userId: string, plateAssetId: number): Promise<number> {
    const result = await this.carConfigModel.updateMany(
      { userId, eqpPlateNumber: plateAssetId },
      { $set: { eqpPlateNumber: null } },
    );
    return result.modifiedCount;
  }

  /** Unequips plate from every config except the target config. */
  async clearPlateFromOtherConfigs(
    userId: string,
    plateAssetId: number,
    keepConfigId: string,
  ): Promise<number> {
    const result = await this.carConfigModel.updateMany(
      {
        userId,
        _id: { $ne: keepConfigId },
        eqpPlateNumber: plateAssetId,
      },
      { $set: { eqpPlateNumber: null } },
    );
    return result.modifiedCount;
  }
}
