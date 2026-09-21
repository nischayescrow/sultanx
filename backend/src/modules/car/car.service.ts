import { forwardRef, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { CarRepository } from './repository/car.repository';
import { RedisService } from '../redis/redis.service';
import { MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { localizeFields } from '../localization/localization.service';
import { CarResDocType, CarResponseDocType } from './types/car.type';

@Injectable()
export class CarService {
  constructor(
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly carRepo: CarRepository,
  ) {}

  /** Loads a car by Mongo id with optional Redis cache and localized name. */
  async findById(
    id: string,
    all: boolean = false,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ) {
    try {
      if (!projection) {
        const getDataFromRedis = await this.redisService.get(`carData:${id}`);

        if (getDataFromRedis) {
          const data = JSON.parse(getDataFromRedis);

          return {
            data: localizeFields<CarResDocType>(data, ['name'], lang),
          };
        }
      }

      const findCar = await this.carRepo.findById(id, all);

      if (!findCar) {
        console.log('Car do not found!', id);
        throw new NotFoundException('Car do not found!');
      }

      if (!projection) {
        await this.redisService.set(`carData:${findCar._id}`, findCar);
      }

      return {
        data: localizeFields<CarResDocType>(findCar, ['name'], lang),
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Resolves a car by catalog `assetId` (game-facing id). */
  async findByAssetId(
    assetId: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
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

      const findCar = await this.carRepo.findByAssetId(assetId);

      if (!findCar) {
        console.log('Car do not found!', assetId);
        throw new NotFoundException('Car do not found!');
      }

      if (!projection) {
        await this.redisService.set(`carData:assetId:${assetId}`, findCar);
      }

      return {
        data: localizeFields<CarResDocType>(findCar, ['name'], lang),
      };
    } catch (error) {
      console.log(error);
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
      } else {
        return {
          data: [],
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
