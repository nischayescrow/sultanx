import { Injectable, NotFoundException } from '@nestjs/common';
import { CarRepository } from './repository/car.repository';
import { CarDocument } from './schemas/car.schema';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class CarService {
  constructor(
    private readonly redisService: RedisService,
    private readonly carRepo: CarRepository,
  ) {}

  async findById(id: string, all: boolean = false) {
    try {
      //Get user from redis if exist
      const getDataFromRedis = await this.redisService.get(`carData:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findCar = await this.carRepo.findById(id, all);

      // console.log('findById', findConfig);

      if (!findCar) {
        throw new NotFoundException('Car do not found!');
      }

      const data: Partial<CarDocument> & { id: string } = {
        id: findCar.id,
        name: findCar.name,
        topSpeed: findCar.topSpeed,
        breaking: findCar.breaking,
        fuel: findCar.fuel,
        locked: findCar.locked,
        unlockedAtLevel: findCar.unlockedAtLevel,
        status: findCar.status,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`carData:${findCar.id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 1) {
    try {
      const findCar = await this.carRepo.search(text, limit, page);

      // console.log(findCar);

      if (findCar && findCar.data && findCar.data.length > 0) {
        const data = findCar.data.map((c) => {
          return {
            id: c.id,
            name: c.name,
            topSpeed: c.topSpeed,
            breaking: c.breaking,
            fuel: c.fuel,
            locked: c.locked,
            unlockedAtLevel: c.unlockedAtLevel,
            status: c.status,
          };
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

  async findAll(limit: number = 10, page: number = 1) {
    try {
      const findCar = await this.carRepo.findAll(limit, page);

      if (findCar && findCar.data && findCar.data.length > 0) {
        const data = findCar.data.map((c) => {
          return {
            id: c.id,
            name: c.name,
            topSpeed: c.topSpeed,
            breaking: c.breaking,
            fuel: c.fuel,
            locked: c.locked,
            unlockedAtLevel: c.unlockedAtLevel,
            status: c.status,
          };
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
