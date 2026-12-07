import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  Logger,
} from '@nestjs/common';
import { CarConfigRepository } from './repository/car-config.repository';
import { RedisService } from '../redis/redis.service';
import {
  CarThemeLoadoutDto,
  CreateCarConfigDto,
  UpdateUserCarConfigDto,
} from './dto/create-car-config.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfig } from './schema/car-config.schema';
import { PlayerInventoryService } from '../player-inventory/player-inventory.service';
import {
  PlayerAsset,
  PlayerInventory,
} from '../player-inventory/schema/player-inventory.schema';
import { CAR_ACCESSORY_FIELDS } from '../player-inventory/inventory.fields';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { ClientSession, Types } from 'mongoose';
import { isOwnedPlateValid } from '../player-inventory/plate-asset.util';
import {
  bf9RowUpgrade,
  normalizeSlotRequest,
  toStoredSlot,
} from './utils/slot-empty.util';

const THEME_LOADOUT_KEYS = [
  'eqpDecals',
  'eqpRims',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
  'eqpPlateDecoration',
] as const satisfies ReadonlyArray<keyof CarThemeLoadoutDto>;

/**
 * Decal System #16 Flip (M16): `flipped` and the legacy sign of `radius` (the
 * older clients pack a mirrored decal as a negative radius, and every legacy
 * reader unpacks it from there) are kept in step. A sent `flipped` sets the
 * sign; without it the sign says it (a legacy save); a 0 radius (size unknown)
 * keeps the stored flip of the same design in the same zone.
 */
export function keepDecalFlips<
  T extends {
    decalAssetId: number;
    location: number;
    radius: number;
    flipped?: boolean;
  },
>(
  next: T[],
  stored?: Array<{
    decalAssetId: number;
    location: number;
    flipped?: boolean;
    radius?: number;
  }>,
): T[] {
  return next.map((d) => {
    const size = Math.abs(d.radius ?? 0);
    let flipped = d.flipped;
    if (flipped === undefined && d.radius !== 0) flipped = d.radius < 0;
    if (flipped === undefined) {
      const prev = (stored ?? []).find(
        (s) => s.location === d.location && s.decalAssetId === d.decalAssetId,
      );
      flipped = prev?.flipped ?? (prev?.radius ?? 0) < 0;
    }
    return { ...d, flipped, radius: flipped ? -size : size };
  });
}

@Injectable()
export class CarConfigService {
  private readonly logger = new Logger(CarConfigService.name);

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
    await this.redisService.delLangKeys(`playerInventoryData:user:${userId}`);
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

  /**
   * M17 purchase grant: a bought car arrives with its kit pre-installed
   * (Car Instance & Kit #5) — the loadout and the factory reset snapshot are
   * both the kit. Runs on the purchase transaction's session.
   */
  async createKitConfigInSession(
    userId: string,
    carAssetId: number,
    skinAssetId: number,
    kit: CarThemeLoadoutDto,
    session: ClientSession | null,
  ): Promise<boolean> {
    const loadout = this.normalizeLoadout(kit);
    return this.carConfigRepo.createInSession(
      {
        userId,
        carAssetId,
        skinAssetId,
        ...loadout,
        defaultConfig: { ...loadout, eqpDecals: [...loadout.eqpDecals] },
        slotEmptyNull: true, // BF9: null = empty on this row
      } as CreateCarConfigDto,
      session,
    );
  }

  /** After a committed write made outside this service (M17 purchase): re-cache. */
  async refreshUserCache(userId: string): Promise<void> {
    const userConfigs = await this.carConfigRepo.findByUserId(userId);
    await Promise.all([
      this.redisService.set(`carConfigData:user:${userId}`, userConfigs),
      this.invalidateInventoryDerivedCaches(userId),
    ]);
  }

  /**
   * Fills missing per-car accessory slots with empty defaults: null (BF9:
   * asset id 0 is a real item, so a kit's 0 is kept; a negative id is empty).
   */
  private normalizeLoadout(
    loadout?: CarThemeLoadoutDto,
  ): Required<CarThemeLoadoutDto> {
    return {
      eqpDecals: loadout?.eqpDecals ?? [],
      eqpRims: toStoredSlot(loadout?.eqpRims),
      eqpExhaustFx: toStoredSlot(loadout?.eqpExhaustFx),
      eqpUnderglow: toStoredSlot(loadout?.eqpUnderglow),
      eqpPlateNumber: loadout?.eqpPlateNumber ?? null,
      eqpDriftTail: toStoredSlot(loadout?.eqpDriftTail),
      eqpEngineSound: toStoredSlot(loadout?.eqpEngineSound),
      eqpHornSound: toStoredSlot(loadout?.eqpHornSound),
      eqpPlateDecoration: toStoredSlot(loadout?.eqpPlateDecoration),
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
  private updateLoadout(dto: UpdateUserCarConfigDto): CarThemeLoadoutDto {
    return Object.fromEntries(
      THEME_LOADOUT_KEYS.filter((key) => dto[key] !== undefined).map((key) => [
        key,
        dto[key],
      ]),
    ) as CarThemeLoadoutDto;
  }

  /** Lists all theme configs owned by a user. */
  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<CarConfig>[] }> {
    try {
      if (!projection && userId && Types.ObjectId.isValid(userId)) {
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
        await this.redisService.set(`carConfigData:user:${userId}`, findDocs);
      }

      return { data: findDocs };
    } catch (error) {
      this.logger.error(`findByUserId failed userId=${userId}: ${error}`);
      throw error;
    }
  }

  /** Creates a per-car-skin theme config if it does not already exist for the user. */
  async create(createCarConfigDto: CreateCarConfigDto) {
    try {
      const skinAssetId =
        createCarConfigDto.skinAssetId ?? createCarConfigDto.eqpCarSkins;

      if (skinAssetId === undefined || skinAssetId === null) {
        throw new BadRequestException(
          `Car ${createCarConfigDto.carAssetId} requires a skinAssetId for theme config!`,
        );
      }

      const findUserConfigs = await this.findByUserId(
        createCarConfigDto.userId,
      );

      const existing = findUserConfigs.data.find(
        (doc) =>
          doc.carAssetId === createCarConfigDto.carAssetId &&
          doc.skinAssetId === skinAssetId,
      );

      // Idempotent: return existing theme instead of inserting a duplicate.
      if (existing) {
        return existing as unknown as Awaited<
          ReturnType<CarConfigRepository['create']>
        >;
      }

      const { eqpCarSkins: _selector, ...createDto } = createCarConfigDto;
      const current = this.currentLoadout(createCarConfigDto);
      const defaultConfig = this.normalizeLoadout(
        createCarConfigDto.defaultConfig ?? current,
      );
      // Combo packs may include an underglow the player owns. A new theme
      // still starts unequipped, including the reset snapshot.
      current.eqpUnderglow = null;
      defaultConfig.eqpUnderglow = null;
      const payload: CreateCarConfigDto = {
        ...createDto,
        ...current,
        skinAssetId,
        defaultConfig,
      };

      try {
        // BF9: empty slots on this row are null (0 is asset 0)
        const created = await this.carConfigRepo.create({
          ...payload,
          slotEmptyNull: true,
        } as CreateCarConfigDto);
        await this.writeThroughConfig(created, createCarConfigDto.userId);
        return created;
      } catch (error) {
        // Unique (userId, carAssetId, skinAssetId) race: another request won.
        if (error instanceof ConflictException) {
          const raced = await this.carConfigRepo.findByUserCarSkin(
            createCarConfigDto.userId,
            createCarConfigDto.carAssetId,
            skinAssetId,
          );
          if (raced) {
            await this.writeThroughConfig(raced, createCarConfigDto.userId);
            return raced as unknown as Awaited<
              ReturnType<CarConfigRepository['create']>
            >;
          }
        }
        throw error;
      }
    } catch (error) {
      this.logger.error(
        `create failed userId=${createCarConfigDto.userId} car=${createCarConfigDto.carAssetId}: ${error}`,
      );
      throw error;
    }
  }

  /**
   * Every requested slot must hold an asset the player owns, and car-bound
   * assets (car skins) must belong to the car being configured. `null` and
   * `[]` clear a slot, so they skip validation; asset id 0 is a real item
   * (plates since M16, every per-car slot since BF9) and is checked.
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
          : (field.multi
              ? (requested as number[])
              : [requested as number]
            ).filter((assetId) => typeof assetId === 'number' && assetId >= 0);

      if (assetIds.length < 1) continue;

      for (const assetId of assetIds) {
        // const isOwned = (owned[field.own] ?? []).some(
        //   (asset) => asset.assetId === assetId,
        // );

        // if (!isOwned) {
        //   throw new BadRequestException(
        //     `User does not own given ${field.type} ${assetId}!`,
        //   );
        // }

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
      const inventory =
        await this.playerInventoryService.findByUserIdMongoDoc(userId);

      const skinAssetId =
        updateCarConfigDto.eqpCarSkins ?? inventory.eqpGlobalSkin;
      if (skinAssetId === undefined || skinAssetId === null) {
        throw new BadRequestException('No car skin/theme selected!');
      }

      const ownsSkin = (inventory.ownCarSkins ?? []).some(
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

      // BF9: null / -1 empty a slot, and so does a 0 the player does not own
      // (an older build); asset id 0 is a real item otherwise
      normalizeSlotRequest(updateCarConfigDto, inventory);
      await this.validateLoadout(inventory, carAssetId, updateCarConfigDto);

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
      if (
        plateToEquip !== undefined &&
        plateToEquip !== null &&
        plateToEquip >= 0
      ) {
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

      // a legacy save (PATCH /inventory/user/update, /car-config) that doesn't
      // send `flipped` keeps the zone's stored flip (Decal System #16, M16)
      if (updateCarConfigDto.eqpDecals) {
        updateCarConfigDto.eqpDecals = keepDecalFlips(
          updateCarConfigDto.eqpDecals,
          updatedConfig.eqpDecals,
        );
      }

      const loadout = this.updateLoadout(updateCarConfigDto);
      if (Object.keys(loadout).length < 1) {
        return { status: true };
      }

      // BF9: a row written before BF9 (0 = empty) is turned into the BF9 form
      // (null = empty, marked) by the same write
      const updated = await this.carConfigRepo.updateById(
        String(updatedConfig._id),
        {
          ...loadout,
          ...bf9RowUpgrade(updatedConfig, loadout),
        },
      );

      await this.writeThroughConfig(updated, userId);

      return { status: true };
    } catch (error) {
      this.logger.error(
        `updateByCarAssetId failed userId=${userId} car=${carAssetId}: ${error}`,
      );
      throw error;
    }
  }

  /**
   * G07: a rental / test drive ends (Car Trial #8): the car's own config and
   * its placements go; the rented kit items it lent leave any other car of
   * the Captain (their slot empties). Owned accessories stay owned.
   */
  async removeTimedCar(
    userId: string,
    carAssetId: number,
    skinAssetId: number,
    deleteConfig: boolean,
    lent: readonly { slot: string; assetId: number }[],
  ): Promise<void> {
    if (deleteConfig) {
      const doc = await this.carConfigRepo.findByUserCarSkin(
        userId,
        carAssetId,
        skinAssetId,
        { _id: 1 },
      );
      if (doc) {
        await this.carConfigRepo.deleteOne(userId, carAssetId, skinAssetId);
        await this.redisService.del(`carConfigData:${String(doc._id)}`);
      }
    }
    const bySlot = new Map<string, number[]>();
    for (const l of lent) {
      bySlot.set(l.slot, [...(bySlot.get(l.slot) ?? []), l.assetId]);
    }
    let cleared = 0;
    for (const [slot, ids] of bySlot) {
      cleared += await this.carConfigRepo.clearItems(userId, slot, ids);
    }
    if (cleared > 0) {
      const docs = await this.carConfigRepo.findByUserId(userId, { _id: 1 });
      await Promise.all(
        docs.map((d) =>
          this.redisService.del(`carConfigData:${String(d._id)}`),
        ),
      );
    }
    await this.refreshUserCache(userId);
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
      this.logger.error(`deleteByUserId failed userId=${userId}: ${error}`);
      throw error;
    }
  }
}
