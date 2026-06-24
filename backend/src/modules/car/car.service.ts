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

  async search(
    text: string,
    limit: number = 10,
    page: number = 1,
    lang: Language = Language.ENGLISH,
  ) {
    try {
      const findCar = await this.carRepo.search(text, limit, page);

      // console.log(findCar);

      if (findCar && findCar.data && findCar.data.length > 0) {
        const data = findCar.data.map((c) => {
          const response = {
            id: c._id,
            name: c.name,
            topSpeed: c.topSpeed,
            breaking: c.breaking,
            fuel: c.fuel,
            locked: c.locked,
            unlockedAtLevel: c.unlockedAtLevel,
            status: c.status,
          };

          return localizeFields<CarResponseDocType>(response, ['name'], lang);
        });

        return {
          data,
          total: findCar.total,
          page,
          limit,
        };
      } else {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit: number = 10,
    page: number = 1,
    lang: Language = Language.ENGLISH,
  ) {
    try {
      const findCar = await this.carRepo.findAll(limit, page);

      if (findCar && findCar.data && findCar.data.length > 0) {
        const data = findCar.data.map((c) => {
          const response = {
            id: c._id,
            name: c.name,
            topSpeed: c.topSpeed,
            breaking: c.breaking,
            fuel: c.fuel,
            locked: c.locked,
            unlockedAtLevel: c.unlockedAtLevel,
            status: c.status,
          };

          return localizeFields<CarResponseDocType>(response, ['name'], lang);
        });

        return {
          data,
          total: findCar.total,
          page,
          limit,
        };
      } else {
        return {
          data: [],
          total: 0,
          page,
          limit,
        };
      }
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
