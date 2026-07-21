import { Injectable, NotFoundException } from '@nestjs/common';
import { CarRepository } from './repository/car.repository';
import { CarDocument } from './schemas/car.schema';
import { RedisService } from '../redis/redis.service';
import { MongoProjection } from '@/types/common.type';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { localizeFields } from '../localization/localization.service';
import { CarResDocType, CarResponseDocType } from './types/car.type';

@Injectable()
export class CarService {
  constructor(
    private readonly redisService: RedisService,
    private readonly carRepo: CarRepository,
  ) {}

  async findById(
    id: string,
    all: boolean = false,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ) {
    try {
      if (!projection) {
        //Get user from redis if exist
        const getDataFromRedis = await this.redisService.get(`carData:${id}`);

        if (getDataFromRedis) {
          // console.log('From redis');
          const data = JSON.parse(getDataFromRedis);

          return {
            data: localizeFields<CarResDocType>(data, ['name'], lang),
          };
        }
      }

      const findCar = await this.carRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findCar) {
        console.log('Car do not found!', id);
        throw new NotFoundException('Car do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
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

  async findByAssetId(
    assetId: number,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ) {
    try {
      if (!projection) {
        //Get user from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `carData:assetId:${assetId}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data = JSON.parse(getDataFromRedis);

          return {
            data: localizeFields<CarResDocType>(data, ['name'], lang),
          };
        }
      }

      const findCar = await this.carRepo.findByAssetId(assetId);

      // console.log('findById', findConfig);

      if (!findCar) {
        console.log('Car do not found!', assetId);
        throw new NotFoundException('Car do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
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

  async findAll(all: boolean = false, lang: Language = Language.ENGLISH) {
    try {
      const findCar = await this.carRepo.findAll(all);

      if (findCar && findCar.length > 0) {
        const data = findCar.map((c) => {
          const response = {
            assetId: c.assetId,
            name: c.name,
            topSpeed: c.topSpeed,
            breaking: c.breaking,
            fuel: c.fuel,
            unlockedAtLevel: c.unlockedAtLevel,
            status: c.status,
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
