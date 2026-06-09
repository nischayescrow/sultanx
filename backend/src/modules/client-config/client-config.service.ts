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
import { GameSettingService } from '../game-setting/game-setting.service';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
  ) {}

  async findByVersion(version: number, user_id: string) {
    try {
      console.log('findByVersion-user_id: ', user_id);

      const userLang = await this.gameSettingService.getUserLang(user_id);

      //Get user from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `masterClientConfig:${version}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findConfig = await this.clientConfigRepo.findByBuildVer(version);

      console.log('findConfig: ', findConfig);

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
            userLang,
          ),
          upcomingStatus: findConfig.underMaintenance.currentStatus,
        },
      };

      //Store user data in redis for 4 hr
      await this.redisService.set(
        `masterClientConfig:${version}:lang:${userLang}`,
        data,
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
