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
import {
  LocalizationService,
  localizeFields,
} from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { ClientConfig } from './schemas/client-config.schema';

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

  /** Resolves master client config for a build version with localized maintenance text. */
  async findByVersion(
    version: number,
    user_id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<{ data: ClientConfigResType }> {
    try {
      const userLang =
        lang ?? (await this.gameSettingService.getUserLang(user_id));

      if (!projection) {
        //Get user from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `masterClientConfig:${version}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: MongoEntity<ClientConfig> = JSON.parse(getDataFromRedis);

          return {
            data: {
              ...data,
              underMaintenance: {
                ...data.underMaintenance,
                message: this.localService.translate(
                  data.underMaintenance.message,
                  userLang,
                ),
              },
            },
          };
        }
      }

      const findConfig = await this.clientConfigRepo.findByBuildVer(
        version,
        projection,
      );

      if (!projection) {
        //Store user data in redis for 4 hr
        await this.redisService.set(
          `masterClientConfig:${version}`,
          findConfig,
        );
      }

      return {
        data: {
          ...findConfig,
          underMaintenance: {
            ...findConfig.underMaintenance,
            message: this.localService.translate(
              findConfig.underMaintenance.message,
              userLang,
            ),
          },
        },
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
