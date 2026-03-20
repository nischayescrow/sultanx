import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientConfigRepository } from './repositories/client-config.repository';
import Redis from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.constant';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    @Inject(REDIS_CLIENT) private redis: Redis,
  ) {}

  async findByVersion(version: string) {
    try {
      const findConfig = await this.clientConfigRepo.findByBuildVer(
        parseInt(version),
      );

      // console.log('findById', findConfig);

      if (!findConfig) {
        throw new NotFoundException('Client config do not found!');
      }

      return {
        data: {
          id: findConfig.id,
          clientBuildVersion: findConfig.clientBuildVersion,
          updateRequired: findConfig.updateRequired,
          underMaintenance: findConfig.underMaintenance,
        },
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
