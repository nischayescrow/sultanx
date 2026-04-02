import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientConfigRepository } from './repositories/client-config.repository';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';
import { ClientConfigDataType } from './types/client-cnofig.types';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    @Inject(REDIS_CLIENT) private redis: Redis,
  ) {}

  async findByVersion(version: number) {
    try {
      //Get user from redis if exist
      const getDataFromRedis = await this.redis.get(
        `masterClientConfig:${version}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findConfig = await this.clientConfigRepo.findByBuildVer(version);

      // console.log('findById', findConfig);

      if (!findConfig) {
        throw new NotFoundException('Client config do not found!');
      }

      const data: ClientConfigDataType = {
        id: findConfig.id,
        clientBuildVersion: findConfig.clientBuildVersion,
        updateRequired: findConfig.updateRequired,
        underMaintenance: findConfig.underMaintenance,
      };

      //Store user data in redis for 4 hr
      await this.redis.set(
        `masterClientConfig:${version}`,
        JSON.stringify(data),
        'EX',
        4 * 60 * 60,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
