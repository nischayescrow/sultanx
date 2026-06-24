import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import { isObjectIdOrHexString } from 'mongoose';
import { CarConfigDocType } from './types/car-confif.type';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
} from './dto/create-car-config.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfig, CarConfigDocument } from './schema/car-config.schema';

@Injectable()
export class CarConfigService {
  constructor(
    private readonly carConfigRepo: CarConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<CarConfig> }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `carConfigData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<CarConfig> = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findDoc = await this.carConfigRepo.findById(id, projection);

      if (!findDoc) {
        throw new NotFoundException('Car config do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`carConfigData:${id}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<CarConfig>[] }> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `carConfigData:user:${userId}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<CarConfig>[] = JSON.parse(getDataFromRedis);

          return { data };
        }
      }

      const findDoc = await this.carConfigRepo.findByUserId(userId, projection);

      if (!findDoc) {
        throw new NotFoundException('Car config do not found!');
      }

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`carConfigData:user:${userId}`, findDoc);
      }

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createCarConfigDto: CreateCarConfigDto) {
    try {
      const created = await this.carConfigRepo.create(createCarConfigDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updateCarConfigDto: UpdateCarConfigDto,
  ): Promise<CarConfigDocument> {
    try {
      //   await this.findById(id);

      const updated = await this.carConfigRepo.update(id, updateCarConfigDto);

      if (!updated) {
        throw new NotFoundException('Error occured while updating Car config!');
      }

      //remove data from redis
      await this.redisService.del(`carConfigData:${id}`);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<CarConfigDocument> {
    try {
      //   const findTrnx = await this.findById(id);

      const deleted = await this.carConfigRepo.delete(id);

      if (!deleted) {
        throw new NotFoundException('Error occured while deleting Car config!');
      }

      //remove data from redis
      await this.redisService.del(`carConfigData:${id}`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    try {
      const findConfigs = await this.carConfigRepo.findByUserId(userId);

      if (!findConfigs || findConfigs.length < 1) {
        return { status: true };
      }

      await Promise.all(
        findConfigs.map(async (config) => {
          await this.deleteById(String(config._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
