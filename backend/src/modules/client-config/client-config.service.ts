import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ClientConfigRepository } from './repositories/client-config.repository';
import { ClientConfigResType } from './types/client-cnofig.types';
import { RedisService } from '../redis/redis.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizationService } from '../localization/localization.service';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  async findByVersion(version: number, lang: Language) {
    try {
      //Get user from redis if exist
      const getDataFromRedis = await this.redisService.get(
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

      const data: ClientConfigResType = {
        id: findConfig.id,
        clientBuildVersion: findConfig.clientBuildVersion,
        updateRequired: findConfig.updateRequired,
        underMaintenance: {
          currentStatus: findConfig.underMaintenance.currentStatus,
          message: await this.localService.translate(
            findConfig.underMaintenance.message,
          ),
          upcomingStatus: findConfig.underMaintenance.currentStatus,
        },
      };

      //Store user data in redis for 4 hr
      await this.redisService.set(`masterClientConfig:${version}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
