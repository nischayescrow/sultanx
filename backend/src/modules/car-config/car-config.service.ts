import {
  BadRequestException,
  forwardRef,
  Inject,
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
  UpdateUserCarConfigDto,
} from './dto/create-car-config.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfig, CarConfigDocument } from './schema/car-config.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import { PlayerAsset } from '../player-inventory/schema/player-inventory.schema';

@Injectable()
export class CarConfigService {
  constructor(
    private readonly carConfigRepo: CarConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInventoryService: PlayerInventoryService,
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

      const findDocs = await this.carConfigRepo.findByUserId(
        userId,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`carConfigData:user:${userId}`, findDocs);
      }

      return { data: findDocs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createCarConfigDto: CreateCarConfigDto) {
    try {
      const findUserConfigs = await this.findByUserId(
        createCarConfigDto.userId,
      );

      const isExist = findUserConfigs.data.map(
        (doc) => doc.assetId === createCarConfigDto.assetId,
      );

      if (isExist && isExist.length > 0) {
        return;
      }

      const [created, _] = await Promise.all([
        this.carConfigRepo.create(createCarConfigDto),
        this.redisService.del(
          `carConfigData:user:${createCarConfigDto.userId}`,
        ),
        this.redisService.delPattern(
          `playerInventoryData:user:${createCarConfigDto.userId}:*`,
        ),
      ]);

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
      const updated = await this.carConfigRepo.updateById(
        id,
        updateCarConfigDto,
      );

      //remove data from redis
      await Promise.all([
        this.redisService.del(`carConfigData:${id}`),
        this.redisService.del(`carConfigData:user:${updated.userId}`),
        this.redisService.delPattern(
          `playerInventoryData:user:${updated.userId}:*`,
        ),
      ]);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateByCarAssetId(
    userId: string,
    carAssetId: number,
    updateCarConfigDto: UpdateUserCarConfigDto,
  ): Promise<{ status: boolean }> {
    try {
      const carConfigs = await this.findByUserId(userId);

      const updatedConfig = carConfigs.data.find(
        (config) => carAssetId === config.assetId,
      );

      if (!updatedConfig) {
        throw new BadRequestException('User do not own given car!');
      }

      const findInvetory =
        await this.playerInventoryService.findByUserIdMongoDoc(userId);

      if (updateCarConfigDto.eqpRims) {
        const findRim = findInvetory.ownRims.find(
          (asset: PlayerAsset) => asset.assetId === updateCarConfigDto.eqpRims,
        );

        if (!findRim) {
          throw new BadRequestException(`User do not own given rim!`);
        }
      }

      if (updateCarConfigDto.eqpCarSkins) {
        const findCarSkin = findInvetory.ownCarSkins.find(
          (asset: PlayerAsset) =>
            asset.assetId === updateCarConfigDto.eqpCarSkins,
        );

        if (!findCarSkin) {
          throw new BadRequestException(`User do not own given car skin!`);
        }
      }

      if (updateCarConfigDto.eqpDecals) {
        updateCarConfigDto.eqpDecals.map((decal) => {
          const findDecal = findInvetory.ownDecals.find(
            (asset: PlayerAsset) => asset.assetId === decal,
          );

          if (!findDecal) {
            throw new BadRequestException(
              `User do not own given decal ${decal}!`,
            );
          }
        });
      }

      const updated = await this.carConfigRepo.updateById(
        String(updatedConfig._id),
        updateCarConfigDto,
      );

      //remove data from redis
      await Promise.all([
        this.redisService.del(`carConfigData:${updated._id}`),
        this.redisService.del(`carConfigData:user:${updated.userId}`),
        this.redisService.delPattern(`playerInventoryData:user:${userId}:*`),
      ]);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<CarConfigDocument> {
    try {
      const deleted = await this.carConfigRepo.deleteById(id);

      //remove data from redis
      await Promise.all([
        this.redisService.del(`carConfigData:${id}`),
        this.redisService.del(`carConfigData:user:${deleted.userId}`),
        this.redisService.delPattern(
          `playerInventoryData:user:${deleted.userId}:*`,
        ),
      ]);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string): Promise<{ ok: boolean }> {
    try {
      await this.carConfigRepo.deleteByUserId(userId);

      await Promise.all([
        this.redisService.del(`carConfigData:user:${userId}`),
        this.redisService.delPattern(`playerInventoryData:user:${userId}:*`),
      ]);

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
