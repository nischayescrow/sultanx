import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import {
  CreateCarConfigDto,
  UpdateCarConfigDto,
  UpdateUserCarConfigDto,
} from './dto/create-car-config.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfig, CarConfigDocument } from './schema/car-config.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import {
  PlayerAsset,
  PlayerInventory,
} from '../player-inventory/schema/player-inventory.schema';
import { CAR_ACCESSORY_FIELDS } from '../player-inventory/inventory.fields';
import { AssetDataService } from '../assetData/assetData.service';

@Injectable()
export class CarConfigService {
  constructor(
    private readonly carConfigRepo: CarConfigRepository,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => PlayerInventoryService))
    private readonly playerInventoryService: PlayerInventoryService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
  ) {}

  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  private async invalidateInventoryDerivedCaches(userId: string) {
    await this.redisService.delPattern(`playerInventoryData:user:${userId}:*`);
  }

  private async writeThroughConfig(doc: any, userId: string) {
    const cacheDoc = this.toCacheDoc(doc);
    const userConfigs = await this.carConfigRepo.findByUserId(userId);

    await Promise.all([
      this.redisService.set(`carConfigData:${String(cacheDoc._id)}`, cacheDoc),
      this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
      this.invalidateInventoryDerivedCaches(userId),
    ]);
  }

  private async deleteConfigCaches(
    id: string,
    userId: string,
    refreshUserList = true,
  ) {
    const ops: Promise<unknown>[] = [
      this.redisService.del(`carConfigData:${id}`),
      this.invalidateInventoryDerivedCaches(userId),
    ];

    if (refreshUserList) {
      const userConfigs = await this.carConfigRepo.findByUserId(userId);
      ops.push(
        this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
      );
    } else {
      ops.push(this.redisService.del(`carConfigData:user:${userId}`));
    }

    await Promise.all(ops);
  }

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

      const alreadyExists = findUserConfigs.data.some(
        (doc) => doc.assetId === createCarConfigDto.assetId,
      );

      if (alreadyExists) {
        return;
      }

      // Prefer explicit DTO skin; otherwise catalog metaData.defaultSkinAssetId.
      let eqpCarSkins = createCarConfigDto.eqpCarSkins;
      if (eqpCarSkins === undefined || eqpCarSkins === null) {
        eqpCarSkins =
          (await this.assetDataService.getDefaultSkinAssetId(
            createCarConfigDto.assetId,
          )) ?? 0;
      }

      // Numeric equip slots use 0 for empty (never null); multi slot uses [].
      const payload: CreateCarConfigDto = {
        ...createCarConfigDto,
        eqpDecals: createCarConfigDto.eqpDecals ?? [],
        eqpRims: createCarConfigDto.eqpRims ?? 0,
        eqpCarSkins,
        eqpExhaustFx: createCarConfigDto.eqpExhaustFx ?? 0,
        eqpUnderglow: createCarConfigDto.eqpUnderglow ?? 0,
        eqpPlateNumber: createCarConfigDto.eqpPlateNumber ?? 0,
        eqpDriftTail: createCarConfigDto.eqpDriftTail ?? 0,
        eqpEngineSound: createCarConfigDto.eqpEngineSound ?? 0,
        eqpHornSound: createCarConfigDto.eqpHornSound ?? 0,
      };

      const created = await this.carConfigRepo.create(payload);

      // Write-through canonical config keys; invalidate inventory derived views
      await this.writeThroughConfig(created, createCarConfigDto.userId);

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

      await this.writeThroughConfig(updated, String(updated.userId));

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Every requested slot must hold an asset the player owns, and car-bound
   * assets (car skins) must belong to the car being configured. `0` and `[]`
   * clear a slot, so they skip validation.
   */
  private async validateLoadout(
    inventory: MongoEntity<PlayerInventory>,
    carAssetId: number,
    loadout: UpdateUserCarConfigDto,
  ) {
    const owned = inventory as unknown as Record<string, PlayerAsset[]>;

    for (const field of CAR_ACCESSORY_FIELDS) {
      const requested = (loadout as unknown as Record<string, unknown>)[
        field.car as string
      ];

      if (requested === undefined || requested === null) continue;

      const assetIds = (
        field.multi ? (requested as number[]) : [requested as number]
      ).filter((assetId) => assetId > 0);

      if (assetIds.length < 1) continue;

      for (const assetId of assetIds) {
        const isOwned = (owned[field.own] ?? []).some(
          (asset) => asset.assetId === assetId,
        );

        if (!isOwned) {
          throw new BadRequestException(
            `User do not own given ${field.type} ${assetId}!`,
          );
        }

        if (
          field.carBound &&
          !(await this.assetDataService.isCompatible(
            field.type,
            assetId,
            carAssetId,
          ))
        ) {
          throw new BadRequestException(
            `${field.type} ${assetId} is not compatible with car ${carAssetId}!`,
          );
        }
      }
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

      await this.validateLoadout(findInvetory, carAssetId, updateCarConfigDto);

      const updated = await this.carConfigRepo.updateById(
        String(updatedConfig._id),
        updateCarConfigDto,
      );

      await this.writeThroughConfig(updated, userId);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string): Promise<CarConfigDocument> {
    try {
      const deleted = await this.carConfigRepo.deleteById(id);

      await this.deleteConfigCaches(id, String(deleted.userId), true);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(userId: string): Promise<{ ok: boolean }> {
    try {
      const existing = await this.carConfigRepo.findByUserId(userId, {
        _id: 1,
      });

      await this.carConfigRepo.deleteByUserId(userId);

      await Promise.all([
        ...existing.map((doc) =>
          this.redisService.del(`carConfigData:${String(doc._id)}`),
        ),
        this.redisService.del(`carConfigData:user:${userId}`),
        this.invalidateInventoryDerivedCaches(userId),
      ]);

      return { ok: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
