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

@Injectable()
export class CarInventoryService {
  constructor(
    private readonly carConfigRepo: CarConfigRepository,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: CarConfigDocType }> {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid car config id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `carConfigData:${id}`,
      );

      if (getDataFromRedis) {
        const data: CarConfigDocType = JSON.parse(getDataFromRedis);

        return { data };
      }

      const findDoc = await this.carConfigRepo.findById(id);

      if (!findDoc) {
        throw new NotFoundException('Car config do not found!');
      }

      const data: CarConfigDocType = {
        id: findDoc.id,
        userId: findDoc.userId,
        baseCarId: findDoc.baseCarId,
        acquiredAt: findDoc.acquiredAt,
        decal: findDoc.decal,
        rims: findDoc.rims,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`carConfigData:${id}`, data);

      return { data };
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

  async updateById(id: string, updateCarConfigDto: UpdateCarConfigDto) {
    try {
      //   await this.findById(id);

      const updated = await this.carConfigRepo.update(id, updateCarConfigDto);

      //remove data from redis
      await this.redisService.del(`carConfigData:${id}`);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      //   const findTrnx = await this.findById(id);

      const deleted = await this.carConfigRepo.delete(id);

      //remove data from redis
      await this.redisService.del(`carConfigData:${id}`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string) {
    try {
      const findConfigs = await this.carConfigRepo.findByUserId(userId);

      if (!findConfigs || findConfigs.length < 1) {
        return;
      }

      await Promise.all(
        findConfigs.map(async (config) => {
          await this.deleteById(config.id);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
