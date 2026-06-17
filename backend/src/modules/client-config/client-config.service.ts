import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString, Model } from 'mongoose';
import { UpdateClientConfigDto } from './dto/update-config.dto';
import { CreateClientConfigDto } from './dto/create-config.dto';
import { InjectModel } from '@nestjs/mongoose';
import { ClientConfig } from './schemas/client-config.schema';
import { ClientConfigRepository } from './repositories/client-config.repository';
import {
  ClientConfigDataType,
  ClientConfigPayloadType,
  ClientConfigResType,
} from './types/client-config.type';
import Redis from 'ioredis';
import { LocalizationService } from '../localization/localization.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class ClientConfigService {
  constructor(
    private readonly clientConfigRepo: ClientConfigRepository,
    private readonly localService: LocalizationService,
    private readonly redisService: RedisService,
  ) {
    console.log('Client configed initialized!!');
  }

  async findById(id: string) {
    try {
      //Get user from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `masterClientConfig:id:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findConfig = await this.clientConfigRepo.findById(id);

      // console.log('findById', findConfig);

      if (!findConfig) {
        throw new NotFoundException('Client Config do not found!');
      }

      const data: ClientConfigDataType = {
        id: findConfig.id,
        clientBuildVersion: findConfig.clientBuildVersion,
        updateRequired: findConfig.updateRequired,
        underMaintenance: findConfig.underMaintenance,
      };

      //Store config data in redis for 4 hr
      await this.redisService.set(`masterClientConfig:id:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByVersion(version: number) {
    try {
      //Get user from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `masterClientConfig:version:${version}`,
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

      //Store config data in redis for 4 hr
      await this.redisService.set(
        `masterClientConfig:version:${version}`,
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

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findConfigs = await this.clientConfigRepo.findAll(limit, page);

      // console.log(findConfigs);

      if (!findConfigs.data || findConfigs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: ClientConfigResType[] = findConfigs.data.map((config) => {
        return {
          id: config.id,
          clientBuildVersion: config.clientBuildVersion,
          updateRequired: config.updateRequired,
          underMaintenance: {
            currentStatus: config.underMaintenance.currentStatus,
            upcomingStatus: config.underMaintenance.upcomingStatus,
            message: config.underMaintenance.message.en,
          },
          createdAt: config.createdAt,
          updatedAt: config.updatedAt,
        };
      });

      return {
        data,
        total: findConfigs.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findConfigs = await this.clientConfigRepo.search(text, limit, page);

      // console.log('findConfigs: ', findConfigs);

      if (!findConfigs.data || findConfigs.data.length <= 0) {
        return { data: [], total: 0, page, limit };
      }

      const data: ClientConfigResType[] = findConfigs.data.map((config) => {
        return {
          id: String(config._id),
          clientBuildVersion: config.clientBuildVersion,
          updateRequired: config.updateRequired,
          underMaintenance: {
            currentStatus: config.underMaintenance.currentStatus,
            upcomingStatus: config.underMaintenance.upcomingStatus,
            message: config.underMaintenance.message.en,
          },
          createdAt: config.createdAt,
          updatedAt: config.updatedAt,
        };
      });

      return {
        data,
        total: findConfigs.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createClientConfigDto: CreateClientConfigDto) {
    try {
      const findConfig = await this.clientConfigRepo.findByBuildVer(
        createClientConfigDto.clientBuildVersion,
      );

      // console.log('findConfig: ', findConfig);

      if (findConfig) {
        throw new BadRequestException(
          'Config with that build version already exist!',
        );
      }

      const payload: ClientConfigPayloadType = {
        clientBuildVersion: createClientConfigDto.clientBuildVersion,
        updateRequired: createClientConfigDto.updateRequired,
        underMaintenance: {
          currentStatus: createClientConfigDto.underMaintenance.currentStatus,
          upcomingStatus: createClientConfigDto.underMaintenance.upcomingStatus,
          message: {
            en: createClientConfigDto.underMaintenance.message,
            ar: await this.localService.translateText(
              createClientConfigDto.underMaintenance.message,
              Language.ARABIC,
            ),
          },
        },
      };

      const created = await this.clientConfigRepo.create(payload);

      if (created && created.underMaintenance.currentStatus) {
        await this.redisService.sadd(
          `undermaintainance:list`,
          String(created.clientBuildVersion),
        );

        const maintainancePayload = {
          clientBuildVersion: created.clientBuildVersion,
          isUnderMaintainance: true,
          appliedAt: Date.now(),
          isBroadcatedOnce: false,
        };

        await this.redisService.hset(
          `undermaintainance:version:${created.clientBuildVersion}`,
          maintainancePayload,
        );

        console.log('UnderMaintainance triggered!!');

        this.redisService.publish(
          'under-maintenance:changed',
          JSON.stringify(maintainancePayload),
        );
      }

      return {
        message: 'Config created successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateClientConfigDto: UpdateClientConfigDto) {
    try {
      const findConfig = await this.findById(id);

      const oldMaintainanceStatus =
        findConfig.data.underMaintenance.currentStatus;

      // console.log('findConfig: ', findConfig);

      const payload: Partial<ClientConfigPayloadType> = {};

      if (updateClientConfigDto.clientBuildVersion !== undefined) {
        const dubConfig = await this.clientConfigRepo.findByBuildVer(
          updateClientConfigDto.clientBuildVersion,
        );

        if (dubConfig && dubConfig.id !== findConfig.data.id) {
          throw new BadRequestException(
            'Client config with same model already exist!',
          );
        }

        payload.clientBuildVersion = updateClientConfigDto.clientBuildVersion;
      }

      if (updateClientConfigDto.updateRequired !== undefined) {
        payload.updateRequired = updateClientConfigDto.updateRequired;
      }

      if (updateClientConfigDto.underMaintenance !== undefined) {
        const { message, ...rest } = updateClientConfigDto.underMaintenance;

        if (message) {
          const translatedMessage = await this.localService.translateText(
            message,
            Language.ARABIC,
          );

          payload.underMaintenance = Object.assign(
            findConfig.data.underMaintenance,
            {
              ...rest,
              message: {
                en: message,
                ar: translatedMessage,
              },
            },
          );
        } else {
          payload.underMaintenance = Object.assign(
            findConfig.data.underMaintenance,
            {
              ...rest,
            },
          );
        }
      }

      const updated = await this.clientConfigRepo.update(id, payload);

      // Remove old value from redis
      this.redisService.del(
        `masterClientConfig:version:${findConfig.data.clientBuildVersion}`,
      );
      this.redisService.del(`masterClientConfig:id:${findConfig.data.id}`);

      // Under maintenance redis pub/sub event trigger
      if (updated && updated.underMaintenance) {
        if (updated.underMaintenance.currentStatus && !oldMaintainanceStatus) {
          const isAlreadyInMaintainance = await this.redisService.sismember(
            `undermaintainance:list`,
            String(updated.clientBuildVersion),
          );

          console.log('isAlreadyInMaintainance: ', isAlreadyInMaintainance);

          if (isAlreadyInMaintainance === 0) {
            await this.redisService.sadd(
              `undermaintainance:list`,
              String(updated.clientBuildVersion),
            );

            const maintainancePayload = {
              clientBuildVersion: updated.clientBuildVersion,
              isUnderMaintainance: true,
              appliedAt: Date.now(),
              isBroadcatedOnce: false,
            };

            await this.redisService.hset(
              `undermaintainance:version:${updated.clientBuildVersion}`,
              maintainancePayload,
            );

            console.log('UnderMaintainance triggered!!');

            this.redisService.publish(
              'under-maintenance:changed',
              JSON.stringify(maintainancePayload),
            );
          } else {
            console.log('Already under maintainance!');
          }
        }

        if (!updated.underMaintenance.currentStatus) {
          await this.redisService.srem(
            `undermaintainance:list`,
            String(updated.clientBuildVersion),
          );

          await this.redisService.del(
            `undermaintainance:version:${updated.clientBuildVersion}`,
          );

          const maintainancePayload = {
            clientBuildVersion: updated.clientBuildVersion,
            isUnderMaintainance: false,
            removedAt: Date.now(),
            isBroadcatedOnce: false,
          };

          console.log('UnderMaintainance removal triggered!!');

          this.redisService.publish(
            'under-maintenance:changed',
            JSON.stringify(maintainancePayload),
          );
        }
      }

      return {
        message: 'Config updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findConfig = await this.findById(id);

      if (findConfig && findConfig.data.underMaintenance.currentStatus) {
        await this.redisService.srem(
          `undermaintainance:list`,
          String(findConfig.data.clientBuildVersion),
        );

        await this.redisService.del(
          `undermaintainance:version:${findConfig.data.clientBuildVersion}`,
        );

        const maintainancePayload = {
          clientBuildVersion: findConfig.data.clientBuildVersion,
          isUnderMaintainance: false,
          removedAt: Date.now(),
          isBroadcatedOnce: false,
        };

        console.log('UnderMaintainance removal triggered!!');

        this.redisService.publish(
          'under-maintenance:changed',
          JSON.stringify(maintainancePayload),
        );
      }

      await this.clientConfigRepo.delete(id);

      // Remove old value from redis
      this.redisService.del(
        `masterClientConfig:version:${findConfig.data.clientBuildVersion}`,
      );

      this.redisService.del(`masterClientConfig:id:${findConfig.data.id}`);

      return {
        message: 'Config deleted successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
