import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { AchievementDocument } from './schemas/achievement.schema';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    @Inject(REDIS_CLIENT)
    private readonly redis: Redis,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`achievement:${id}`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findById(id);

      //Store data in redis for 4 hr
      await this.redis.set(
        `achievement:${findDoc.id}`,
        JSON.stringify(findDoc),
        'EX',
        4 * 60 * 60,
      );

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(): Promise<{ data: AchievementDocument[] }> {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(`achievement:all`);

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument[] = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findAll();

      //Store data in redis for 4 hr
      await this.redis.set(
        `achievement:all`,
        JSON.stringify(findDoc),
        'EX',
        4 * 60 * 60,
      );

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByGameMode(id: string) {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redis.get(
        `achievement:gamemode:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: AchievementDocument = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findDoc = await this.achievementRepo.findByGameMode(id);

      //Store data in redis for 4 hr
      await this.redis.set(
        `achievement:gamemode:${id}`,
        JSON.stringify(findDoc),
        'EX',
        4 * 60 * 60,
      );

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createAchievementDto: CreateAchievementDto) {
    try {
      const created = await this.achievementRepo.create(createAchievementDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateAchievementDto: UpdateAchievementDto) {
    try {
      await this.findById(id);

      const updated = await this.achievementRepo.update(
        id,
        updateAchievementDto,
      );

      //remove old data from redis
      await this.redis.del(`achievement:${id}`);
      await this.redis.del(`achievement:all`);
      await this.redis.del(`achievement:gamemode:${id}`);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.achievementRepo.delete(id);

      //remove old data from redis
      await this.redis.del(`achievement:${id}`);
      await this.redis.del(`achievement:all`);
      await this.redis.del(`achievement:gamemode:${id}`);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
