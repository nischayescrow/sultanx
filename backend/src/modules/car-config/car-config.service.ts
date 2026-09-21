import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import {
  CarThemeLoadoutDto,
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
import {
  CAR_ACCESSORY_FIELDS,
  carSlotAssetIds,
} from '../player-inventory/inventory.fields';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { isOwnedPlateValid } from '../plate-lease/utils/plate-asset.util';

const THEME_LOADOUT_KEYS = [
  'eqpDecals',
  'eqpRims',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
] as const satisfies ReadonlyArray<keyof CarThemeLoadoutDto>;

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

  /** Normalizes a Mongoose document for Redis serialization. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  /** Drops localized garage views that embed car theme loadouts. */
  private async invalidateInventoryDerivedCaches(userId: string) {
    await this.redisService.delLangKeys(
      `playerInventoryData:user:${userId}`,
    );
  }

  /** Refreshes car-config Redis keys and invalidates dependent inventory caches. */
  private async writeThroughConfig(doc: any, userId: string) {
    const cacheDoc = this.toCacheDoc(doc);
    const userConfigs = await this.carConfigRepo.findByUserId(userId);

    await Promise.all([
      this.redisService.set(`carConfigData:${String(cacheDoc._id)}`, cacheDoc),
      this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
      this.invalidateInventoryDerivedCaches(userId),
    ]);
  }

  /** Fills missing per-car accessory slots with empty defaults. */
  private normalizeLoadout(
    loadout?: CarThemeLoadoutDto,
  ): Required<CarThemeLoadoutDto> {
    return {
      eqpDecals: loadout?.eqpDecals ?? [],
      eqpRims: loadout?.eqpRims ?? 0,
      eqpExhaustFx: loadout?.eqpExhaustFx ?? 0,
      eqpUnderglow: loadout?.eqpUnderglow ?? 0,
      eqpPlateNumber: loadout?.eqpPlateNumber ?? 0,
      eqpDriftTail: loadout?.eqpDriftTail ?? 0,
      eqpEngineSound: loadout?.eqpEngineSound ?? 0,
      eqpHornSound: loadout?.eqpHornSound ?? 0,
    };
  }

  /** Builds a full loadout from create DTO theme keys only. */
  private currentLoadout(
    dto: CreateCarConfigDto,
  ): Required<CarThemeLoadoutDto> {
    return this.normalizeLoadout(
      Object.fromEntries(
        THEME_LOADOUT_KEYS.map((key) => [key, dto[key]]),
      ) as CarThemeLoadoutDto,
    );
  }

  /** Picks only loadout fields present on a user update DTO. */
  private updateLoadout(
    dto: UpdateUserCarConfigDto,
  ): CarThemeLoadoutDto {
    return Object.fromEntries(
      THEME_LOADOUT_KEYS.filter((key) => dto[key] !== undefined).map((key) => [
        key,
        dto[key],
      ]),
    ) as CarThemeLoadoutDto;
  }

  /** Removes config caches after delete; optionally rebuilds the user's config list key. */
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

  /** Loads one car theme config by id with Redis write-through. */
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

  /** Lists all theme configs owned by a user. */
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

  /** Creates a per-car skin theme if it does not already exist for the user. */
  async create(createCarConfigDto: CreateCarConfigDto) {
    try {
      const skinAssetId =
        createCarConfigDto.skinAssetId ?? createCarConfigDto.eqpCarSkins;

      if (skinAssetId === undefined || skinAssetId === null) {
        throw new BadRequestException(
          `Car ${createCarConfigDto.carAssetId} theme config requires skinAssetId!`,
        );
      }

      const findUserConfigs = await this.findByUserId(
        createCarConfigDto.userId,
      );

      const alreadyExists = findUserConfigs.data.some(
        (doc) =>
          doc.carAssetId === createCarConfigDto.carAssetId &&
          doc.skinAssetId === skinAssetId,
      );

      if (alreadyExists) {
        return;
      }

      const { eqpCarSkins: _selector, ...createDto } = createCarConfigDto;
      const current = this.currentLoadout(createCarConfigDto);
      const payload: CreateCarConfigDto = {
        ...createDto,
        ...current,
        skinAssetId,
        defaultConfig: this.normalizeLoadout(
          createCarConfigDto.defaultConfig ?? current,
        ),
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

  /** Admin-style update of a car config document by Mongo id. */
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

      const assetIds =
        field.type === AssetType.DECAL
          ? (
              requested as Array<{
                decalAssetId: number;
              }>
            ).map((decal) => decal.decalAssetId)
          : (
              field.multi ? (requested as number[]) : [requested as number]
            ).filter((assetId) => assetId > 0);

      if (assetIds.length < 1) continue;

      for (const assetId of assetIds) {
        if (field.type === AssetType.NUMBER_PLATE_NUMBER) {
          if (!isOwnedPlateValid(owned[field.own], assetId)) {
            throw new BadRequestException(
              `Plate ${assetId} is not owned or has expired!`,
            );
          }
        } else {
          const isOwned = (owned[field.own] ?? []).some(
            (asset) => asset.assetId === assetId,
          );

          if (!isOwned) {
            throw new BadRequestException(
              `User do not own given ${field.type} ${assetId}!`,
            );
          }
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

  /** Client equip path: upserts theme for car+skin and patches accessory loadout. */
  async updateByCarAssetId(
    userId: string,
    carAssetId: number,
    updateCarConfigDto: UpdateUserCarConfigDto,
  ): Promise<{ status: boolean }> {
    try {
      const findInvetory =
        await this.playerInventoryService.findByUserIdMongoDoc(userId);

      const skinAssetId =
        updateCarConfigDto.eqpCarSkins ?? findInvetory.eqpGlobalSkin;
      if (skinAssetId === undefined || skinAssetId === null) {
        throw new BadRequestException('No car skin/theme selected!');
      }

      const ownsSkin = (findInvetory.ownCarSkins ?? []).some(
        (skin) => skin.assetId === skinAssetId,
      );
      if (
        !ownsSkin ||
        !(await this.assetDataService.isCompatible(
          AssetType.CAR_SKIN,
          skinAssetId,
          carAssetId,
        ))
      ) {
        throw new BadRequestException(
          `User does not own car skin ${skinAssetId} for car ${carAssetId}!`,
        );
      }

      await this.validateLoadout(findInvetory, carAssetId, updateCarConfigDto);

      const carConfigs = await this.findByUserId(userId);
      let updatedConfig = carConfigs.data.find(
        (config) =>
          carAssetId === config.carAssetId &&
          skinAssetId === config.skinAssetId,
      );

      if (!updatedConfig) {
        updatedConfig = await this.create({
          userId,
          carAssetId,
          skinAssetId,
        });
      }

      if (!updatedConfig) {
        throw new BadRequestException('Car theme config could not be created!');
      }

      const plateToEquip = updateCarConfigDto.eqpPlateNumber;
      if (plateToEquip !== undefined && plateToEquip > 0) {
        const cleared = await this.carConfigRepo.clearPlateFromOtherConfigs(
          userId,
          plateToEquip,
          String(updatedConfig._id),
        );
        if (cleared > 0) {
          const userConfigs = await this.carConfigRepo.findByUserId(userId);
          await Promise.all([
            this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
            this.invalidateInventoryDerivedCaches(userId),
          ]);
        }
      }

      const loadout = this.updateLoadout(updateCarConfigDto);
      if (Object.keys(loadout).length < 1) {
        return { status: true };
      }

      const updated = await this.carConfigRepo.updateById(
        String(updatedConfig._id),
        loadout,
      );

      await this.writeThroughConfig(updated, userId);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /** Deletes one theme config and clears related caches. */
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

  /** Removes all car configs for account deletion or reset flows. */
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
