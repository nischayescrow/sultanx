import { forwardRef, Inject, Injectable, Logger } from '@nestjs/common';
import { CarRepository } from './repository/car.repository';
import { RedisService } from '../redis/redis.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { localizeFields } from '../localization/localization.service';
import { CarResDocType, CarResponseDocType } from './types/car.type';
import { Car } from './schemas/car.schema';
import { Types } from 'mongoose';

@Injectable()
export class CarService {
  private readonly logger = new Logger(CarService.name);

  constructor(
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly carRepo: CarRepository,
  ) {}

  /** Write-through both Mongo-id and assetId Redis keys for the same catalog doc. */
  private async cacheCar(doc: MongoEntity<Car>) {
    await this.redisService.setMany([
      { key: `carData:${String(doc._id)}`, data: doc },
      { key: `carData:assetId:${doc.assetId}`, data: doc },
    ]);
  }

  /** Loads a car by Mongo id with optional Redis cache and localized name. */
  async findById(
    id: string,
    all: boolean = false,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ) {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(`carData:${id}`);

        if (getDataFromRedis) {
          const data = JSON.parse(getDataFromRedis);

          return {
            data: localizeFields<CarResDocType>(data, ['name'], lang),
          };
        }
      }

      const findCar = await this.carRepo.findById(id, all, projection);

      if (!projection) {
        await this.cacheCar(findCar);
      }

      return {
        data: localizeFields<CarResDocType>(findCar, ['name'], lang),
      };
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Resolves a car by catalog `assetId` (game-facing id). */
  async findByAssetId(
    assetId: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
    all: boolean = false,
  ) {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(
          `carData:assetId:${assetId}`,
        );

        if (getDataFromRedis) {
          const data = JSON.parse(getDataFromRedis);

          return {
            data: localizeFields<CarResDocType>(data, ['name'], lang),
          };
        }
      }

      const findCar = await this.carRepo.findByAssetId(
        assetId,
        all,
        projection,
      );

      if (!projection) {
        await this.cacheCar(findCar);
      }

      return {
        data: localizeFields<CarResDocType>(findCar, ['name'], lang),
      };
    } catch (error) {
      this.logger.error(`findByAssetId failed assetId=${assetId}: ${error}`);
      throw error;
    }
  }

  /** Lists cars for garage/bootstrap flows with localized names and decal defaults. */
  async findAll(all: boolean = false, lang: Language = Language.ENGLISH) {
    try {
      const findCar = await this.carRepo.findAll(all);

      if (findCar && findCar.length > 0) {
        const data = findCar.map((c) => {
          const response = {
            assetId: c.assetId,
            name: c.name,
            status: c.status,
            defaultDecalGeometry: c.defaultDecalGeometry ?? [],
          };

          return localizeFields<CarResponseDocType>(response, ['name'], lang);
        });

        return {
          data,
        };
      }

      return {
        data: [],
      };
    } catch (error) {
      this.logger.error(`findAll failed: ${error}`);
      throw error;
    }
  }
}
