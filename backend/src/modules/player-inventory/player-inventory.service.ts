import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  OnModuleInit,
} from '@nestjs/common';
import {
  PlayerAssetDto,
  UpdatePlayerInventoryDto,
} from './dto/create-player-inventory.dto';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import {
  EquippedInventoryDoc,
  EquippedSlots,
  EquippedSlotsRes,
  PlayerAssetLocalized,
  PlayerAssetRes,
  PlayerCarRes,
  PlayerInvetoryByUser,
} from './types/player-inventory.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import {
  PlayerAsset,
  PlayerInventory,
  PlayerInventoryDocument,
} from './schema/player-inventory.schema';
import {
  CAR_ACCESSORY_FIELDS,
  FIELD_BY_EQP_RES_KEY,
  FIELD_BY_TYPE,
  INVENTORY_FIELDS,
  InventoryField,
} from './inventory.fields';
import {
  UpdateCarConfigByUserItemDto,
  UpdatePlayerInvByUserDto,
} from './dto/update-player-inv-by-user.dto';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfigService } from '../car-config/car-config.service';
import { UpdateUserCarConfigDto } from '../car-config/dto/create-car-config.dto';
import {
  AssetDataService,
  AssetRef,
  assetRefKey,
} from '../assetData/assetData.service';
import {
  AssetData,
  AssetRarity,
  AssetType,
} from '../assetData/schemas/assetData.schema';
import { CarConfig } from '../car-config/schema/car-config.schema';
import { QueueService } from '@/modules/queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { SocketService } from '../socket/socket.service';
import { FriendProfileField } from '../user/types/user.type';

/** DTO equip keys that affect the friend-list snapshot. */
const FRIEND_SNAPSHOT_EQUIP_KEYS = [
  'equipped_avatarFrame',
  'equipped_nameFrame',
  'equipped_title',
  'equipped_badges',
] as const satisfies ReadonlyArray<
  Extract<keyof UpdatePlayerInvByUserDto, FriendProfileField>
>;

/** Car-config loadout keys accepted on each car_configs item (excludes target carAssetId). */
const CAR_CONFIG_LOADOUT_KEYS = [
  'eqpDecals',
  'eqpRims',
  'eqpCarSkins',
  'eqpExhaustFx',
  'eqpUnderglow',
  'eqpPlateNumber',
  'eqpDriftTail',
  'eqpEngineSound',
  'eqpHornSound',
] as const satisfies ReadonlyArray<keyof UpdateUserCarConfigDto>;

type InventoryFields = Record<string, unknown>;

/** Update payload; keys may be field names or dot-notation slot paths. */
type InventoryUpdate = Record<string, unknown>;

@Injectable()
export class PlayerInventoryService implements OnModuleInit {
  constructor(
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => AssetDataService))
    private readonly assetDataService: AssetDataService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
    @Inject(forwardRef(() => CarConfigService))
    private readonly carConfigService: CarConfigService,
    private readonly queueService: QueueService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
  ) {}

  async onModuleInit() {
    await this.createDeafultInvPayload(false);
  }

  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  private async invalidateDerivedInventoryCaches(userId: string) {
    await this.redisService.delPattern(`playerInventoryData:user:${userId}:*`);
  }

  private async writeThroughCanonicalInventory(doc: any) {
    const cacheDoc = this.toCacheDoc(doc);
    const id = String(cacheDoc._id);
    const userId = String(cacheDoc.userId);

    await Promise.all([
      this.redisService.set(`playerInventoryData:${id}`, cacheDoc),
      this.redisService.set(
        `playerInventoryData:user:mongo:${userId}`,
        cacheDoc,
      ),
      this.invalidateDerivedInventoryCaches(userId),
    ]);
  }

  private async deleteInventoryCaches(id: string, userId: string) {
    await Promise.all([
      this.redisService.del(`playerInventoryData:${id}`),
      this.redisService.del(`playerInventoryData:user:mongo:${userId}`),
      this.invalidateDerivedInventoryCaches(userId),
    ]);
  }

  //CRUD apis
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<PlayerInventory> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findInvetory = await this.playerInvetoryRepo.findById(
        id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(`playerInventoryData:${id}`, findInvetory);
      }

      return findInvetory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  private catalogName(
    catalog: Map<string, MongoEntity<AssetData>>,
    assetType: AssetType,
    assetId: number,
    lang: Language,
  ): string {
    const doc = catalog.get(assetRefKey(assetType, assetId));
    if (!doc?.assetName) return '';

    const names = doc.assetName as unknown as Record<string, string>;
    return names[lang] ?? names.en ?? '';
  }

  private parentCarId(
    catalog: Map<string, MongoEntity<AssetData>>,
    assetType: AssetType,
    assetId: number,
  ): number {
    return (
      catalog.get(assetRefKey(assetType, assetId))?.metaData?.parentAssetId ?? 0
    );
  }

  private toLocalizedNamed(
    assetId: number | null | undefined,
    assetType: AssetType,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
  ): PlayerAssetLocalized | null {
    if (assetId === null || assetId === undefined) return null;

    return {
      assetId,
      assetName: this.catalogName(catalog, assetType, assetId, lang),
    };
  }

  async findEquippedByUserIds(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, EquippedInventoryDoc>> {
    if (userIds.length === 0) return new Map();

    const inventories = await this.playerInvetoryRepo.findByUserIds(userIds, {
      userId: 1,
      eqpAvatarFrame: 1,
      eqpNameFrame: 1,
      eqpTitle: 1,
      eqpBadges: 1,
    });

    const refs: AssetRef[] = [];
    for (const inventory of inventories) {
      if (inventory.eqpTitle != null) {
        refs.push({
          assetType: AssetType.PLAYER_TITLE,
          assetId: inventory.eqpTitle,
        });
      }
      for (const slot of [1, 2, 3] as const) {
        const badgeId = inventory.eqpBadges?.[slot];
        if (badgeId != null) {
          refs.push({ assetType: AssetType.BADGE, assetId: badgeId });
        }
      }
    }

    const catalog = await this.assetDataService.fetchFullDocs(refs);

    return new Map(
      inventories.map((inventory) => [
        String(inventory.userId),
        {
          eqpAvatarFrame: inventory.eqpAvatarFrame ?? 0,
          eqpNameFrame: inventory.eqpNameFrame ?? 0,
          eqpTitle: this.toLocalizedNamed(
            inventory.eqpTitle,
            AssetType.PLAYER_TITLE,
            catalog,
            lang,
          ),
          eqpBadges: {
            1: this.toLocalizedNamed(
              inventory.eqpBadges?.[1],
              AssetType.BADGE,
              catalog,
              lang,
            ),
            2: this.toLocalizedNamed(
              inventory.eqpBadges?.[2],
              AssetType.BADGE,
              catalog,
              lang,
            ),
            3: this.toLocalizedNamed(
              inventory.eqpBadges?.[3],
              AssetType.BADGE,
              catalog,
              lang,
            ),
          },
        },
      ]),
    );
  }

  async findByUserIdMongoDoc(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    try {
      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:user:mongo:${id}`,
        );

        if (getDataFromRedis) {
          const data: MongoEntity<PlayerInventory> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findInvetory = await this.playerInvetoryRepo.findByUserId(
        id,
        projection,
      );

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerInventoryData:user:mongo:${id}`,
          findInvetory,
        );
      }

      return findInvetory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  private ownedOf(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
  ): PlayerAsset[] {
    return ((inventory as InventoryFields)[field.own] as PlayerAsset[]) ?? [];
  }

  private equippedOf(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
  ): number | EquippedSlots | null {
    if (!field.eqp) return null;

    const value = (inventory as InventoryFields)[field.eqp];
    if (value === undefined || value === null) return null;

    return value as number | EquippedSlots;
  }

  private toAssetRes(
    asset: PlayerAsset,
    assetType: AssetType,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
  ): PlayerAssetRes {
    return {
      assetId: asset.assetId,
      assetUniqueId: `${assetType}${asset.assetId}`,
      assetName: this.catalogName(catalog, assetType, asset.assetId, lang),
      assetRarity:
        catalog.get(assetRefKey(assetType, asset.assetId))?.rarity ??
        AssetRarity.COMMON,
      isNew: Boolean(asset.isNew),
    };
  }

  private toCarRes(
    car: PlayerAsset,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
    config?: MongoEntity<CarConfig>,
  ): PlayerCarRes {
    const loadout: Record<string, number | number[]> = {};

    for (const accessory of CAR_ACCESSORY_FIELDS) {
      const slot = accessory.car as string;
      const stored = config
        ? (config as unknown as InventoryFields)[slot]
        : undefined;

      if (accessory.multi) {
        loadout[slot] = Array.isArray(stored) ? stored : [];
      } else {
        // Empty slots are 0, never null.
        loadout[slot] =
          typeof stored === 'number' && Number.isFinite(stored) ? stored : 0;
      }
    }

    return {
      ...this.toAssetRes(car, AssetType.CAR_MODEL, catalog, lang),
      ...loadout,
    } as PlayerCarRes;
  }

  /**
   * Unique catalog refs for owned assets only.
   * Equipped slots reference members of the matching own* arrays, so they
   * do not need a separate catalog fetch.
   */
  private collectCatalogRefs(inventory: Partial<PlayerInventory>): AssetRef[] {
    const byKey = new Map<string, AssetRef>();

    for (const field of INVENTORY_FIELDS) {
      for (const asset of this.ownedOf(inventory, field)) {
        byKey.set(assetRefKey(field.type, asset.assetId), {
          assetType: field.type,
          assetId: asset.assetId,
        });
      }
    }

    return [...byKey.values()];
  }

  private async toGaragePayload(
    inventory: Partial<PlayerInventory>,
    carConfigs: MongoEntity<CarConfig>[],
    lang: Language,
  ): Promise<PlayerInvetoryByUser> {
    const catalog = await this.assetDataService.fetchFullDocs(
      this.collectCatalogRefs(inventory),
    );

    const configByCar = new Map(
      carConfigs.map((config) => [config.assetId, config]),
    );

    const data: PlayerInvetoryByUser = {};

    for (const field of INVENTORY_FIELDS) {
      const owned = this.ownedOf(inventory, field);
      const equipped = this.equippedOf(inventory, field);

      if (field.type === AssetType.CAR_MODEL) {
        data[field.resOwn] = owned.map((car) =>
          this.toCarRes(car, catalog, lang, configByCar.get(car.assetId)),
        );
        data[field.resEqp as string] =
          typeof equipped === 'number' ? equipped : null;
        continue;
      }

      data[field.resOwn] = owned.map((asset) =>
        field.carBound
          ? {
              ...this.toAssetRes(asset, field.type, catalog, lang),
              carAssetId: this.parentCarId(catalog, field.type, asset.assetId),
            }
          : this.toAssetRes(asset, field.type, catalog, lang),
      );

      if (!field.resEqp) continue;

      if (field.slots) {
        const slots = (equipped ?? {}) as EquippedSlots;

        data[field.resEqp] = Object.fromEntries(
          field.slots.map((slot) => [slot, slots[slot] ?? null]),
        ) as EquippedSlotsRes;
      } else {
        data[field.resEqp] = typeof equipped === 'number' ? equipped : null;
      }
    }

    return data;
  }

  async findByUserId(
    id: string,
    lang?: Language,
  ): Promise<{ data: PlayerInvetoryByUser }> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerInventoryData:user:${id}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        const data: PlayerInvetoryByUser = JSON.parse(getDataFromRedis);

        return { data };
      }

      const [findInvetory, carConfigs] = await Promise.all([
        this.findByUserIdMongoDoc(id),
        this.carConfigService.findByUserId(id),
      ]);

      const data = await this.toGaragePayload(
        findInvetory,
        carConfigs.data,
        userLang,
      );

      //Store data in redis for 4 hr
      await this.redisService.set(
        `playerInventoryData:user:${id}:lang:${userLang}`,
        data,
      );

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(
    id: string,
    updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ): Promise<PlayerInventoryDocument> {
    try {
      updatePlayerInventoryDto = removeUndefined(updatePlayerInventoryDto);

      const findInvetory = await this.findById(id);

      if (
        updatePlayerInventoryDto.userId &&
        String(findInvetory.userId) !== updatePlayerInventoryDto.userId
      ) {
        const findOtherInvetory = await this.findByUserIdMongoDoc(
          updatePlayerInventoryDto.userId,
        );

        if (findOtherInvetory && String(findOtherInvetory._id) !== id) {
          throw new BadRequestException('Player inventory already exist!');
        }
      }

      const updated = await this.playerInvetoryRepo.update(
        id,
        updatePlayerInventoryDto,
      );

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occured while updating inventory!',
        );
      }

      // Write-through canonical inventory docs; invalidate localized/derived views
      await this.writeThroughCanonicalInventory(updated);

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  private requireOwned(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
    assetId: number,
  ): number {
    const owned = this.ownedOf(inventory, field).find(
      (asset) => asset.assetId === assetId,
    );

    // console.log('owned', owned);

    if (!owned) {
      throw new BadRequestException(
        `User do not own given ${field.resEqp ?? field.resOwn}!`,
      );
    }

    return owned.assetId;
  }

  private buildEquipSlots(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
    requested: Record<string, number | null>,
  ): EquippedSlots {
    const current = (this.equippedOf(inventory, field) ?? {}) as EquippedSlots;

    const slots: EquippedSlots = Object.fromEntries(
      (field.slots ?? []).map((slot) => [slot, current[slot] ?? null]),
    );

    for (const [slot, assetId] of Object.entries(requested)) {
      if (assetId === undefined) continue;

      if (!field.slots?.includes(Number(slot))) {
        throw new BadRequestException(
          `Slot ${slot} is not available for ${field.resEqp}!`,
        );
      }

      slots[slot] =
        assetId === null ? null : this.requireOwned(inventory, field, assetId);
    }

    return slots;
  }

  /*
   * When an owned asset is equipped, clear its `isNew` flag on the own* list.
   * Writes the full own array only if something actually changed.
   */
  private clearIsNewOnEquip(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
    assetIds: number[],
    target: InventoryUpdate,
  ) {
    const ids = [...new Set(assetIds.filter((id) => typeof id === 'number'))];
    if (!ids.length) return;

    const base =
      (target[field.own] as PlayerAsset[] | undefined) ??
      this.ownedOf(inventory, field);

    let changed = false;
    const next = base.map((asset) => {
      if (ids.includes(asset.assetId) && asset.isNew) {
        changed = true;
        return { ...asset, isNew: false };
      }
      return asset;
    });

    if (changed) {
      target[field.own] = next;
    }
  }

  private toCarConfigLoadout(
    item: UpdateCarConfigByUserItemDto,
  ): UpdateUserCarConfigDto {
    const loadout: UpdateUserCarConfigDto = {};

    for (const key of CAR_CONFIG_LOADOUT_KEYS) {
      if (item[key] !== undefined) {
        loadout[key] = item[key] as never;
      }
    }

    return loadout;
  }

  /*
   * Resolve which car-config to patch:
   * carAssetId → skin parentAssetId → currently equipped car.
   */
  private async resolveCarConfigTarget(
    inventory: Partial<PlayerInventory>,
    item: UpdateCarConfigByUserItemDto,
  ): Promise<number> {
    const carField = FIELD_BY_TYPE.get(AssetType.CAR_MODEL);

    if (!carField) {
      throw new InternalServerErrorException('Car field map is missing!');
    }

    if (item.carAssetId !== undefined && item.carAssetId !== null) {
      return this.requireOwned(inventory, carField, item.carAssetId);
    }

    if (item.eqpCarSkins !== undefined && item.eqpCarSkins !== null) {
      const parentAssetId = await this.assetDataService.getParentAssetId(
        AssetType.CAR_SKIN,
        item.eqpCarSkins,
      );

      if (parentAssetId === undefined) {
        throw new BadRequestException(
          `Car skin ${item.eqpCarSkins} has no parent car!`,
        );
      }

      return this.requireOwned(inventory, carField, parentAssetId);
    }

    const equippedCar = inventory.eqpCar;

    if (equippedCar === undefined || equippedCar === null) {
      throw new BadRequestException('No equipped car to modify!');
    }

    return this.requireOwned(inventory, carField, equippedCar);
  }

  private clearIsNewOnCarLoadout(
    inventory: Partial<PlayerInventory>,
    loadout: UpdateUserCarConfigDto,
    target: InventoryUpdate,
  ) {
    for (const field of CAR_ACCESSORY_FIELDS) {
      const requested = (loadout as Record<string, unknown>)[
        field.car as string
      ];

      if (requested === undefined || requested === null) continue;

      const assetIds = (
        field.multi ? (requested as number[]) : [requested as number]
      ).filter((assetId) => typeof assetId === 'number' && assetId > 0);

      this.clearIsNewOnEquip(inventory, field, assetIds, target);
    }
  }

  private upsertCarUpdate(
    carUpdates: Array<{
      carAssetId: number;
      loadout: UpdateUserCarConfigDto;
    }>,
    carAssetId: number,
    loadout: UpdateUserCarConfigDto,
  ) {
    const existing = carUpdates.find(
      (update) => update.carAssetId === carAssetId,
    );

    if (existing) {
      Object.assign(existing.loadout, loadout);
      return;
    }

    carUpdates.push({ carAssetId, loadout });
  }

  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      console.log('updateDto', updateDto);

      const findInvetory = await this.findByUserIdMongoDoc(user_id);
      const { car_configs, equipped_globalSkin, ...equipDto } = updateDto;

      const target: InventoryUpdate = {};
      const carUpdates: Array<{
        carAssetId: number;
        loadout: UpdateUserCarConfigDto;
      }> = [];

      for (const [key, value] of Object.entries(equipDto)) {
        if (value === undefined || value === null) {
          continue;
        }

        const field = FIELD_BY_EQP_RES_KEY.get(key);

        if (!field?.eqp) {
          throw new BadRequestException(`${key} can not be equipped!`);
        }

        if (field.slots) {
          const requested = value as Record<string, number | null>;
          const slots = this.buildEquipSlots(findInvetory, field, requested);

          for (const [slot, assetId] of Object.entries(slots)) {
            target[`${field.eqp}.${slot}`] = assetId;
          }

          const equippedIds = Object.values(requested).filter(
            (assetId): assetId is number => typeof assetId === 'number',
          );
          this.clearIsNewOnEquip(findInvetory, field, equippedIds, target);
        } else {
          const assetId = this.requireOwned(
            findInvetory,
            field,
            value as number,
          );
          target[field.eqp] = assetId;
          this.clearIsNewOnEquip(findInvetory, field, [assetId], target);
        }
      }

      // temporary fix for global skin
      if (equipped_globalSkin !== undefined && equipped_globalSkin !== null) {
        const skinField = FIELD_BY_TYPE.get(
          AssetType.CAR_SKIN,
        ) as InventoryField;

        target.eqpGlobalSkin = this.requireOwned(
          findInvetory,
          skinField,
          equipped_globalSkin,
        );
      }

      if (
        car_configs !== undefined &&
        car_configs !== null &&
        car_configs.length > 0
      ) {
        const activeCarId =
          typeof target.eqpCar === 'number'
            ? target.eqpCar
            : findInvetory.eqpCar;

        for (const item of car_configs) {
          const carAssetId = await this.resolveCarConfigTarget(
            findInvetory,
            item,
          );
          const loadout = this.toCarConfigLoadout(item);

          if (Object.keys(loadout).length > 0) {
            this.clearIsNewOnCarLoadout(findInvetory, loadout, target);
            this.upsertCarUpdate(carUpdates, carAssetId, loadout);

            // if (
            //   loadout.eqpCarSkins !== undefined &&
            //   activeCarId !== undefined &&
            //   activeCarId !== null &&
            //   carAssetId === activeCarId &&
            //   updateDto.equipped_globalSkin === undefined
            // ) {
            //   target.eqpGlobalSkin =
            //     loadout.eqpCarSkins > 0 ? loadout.eqpCarSkins : null;
            // }
          }
        }
      }

      // console.log('target', target);

      const updated =
        Object.keys(target).length > 0
          ? await this.playerInvetoryRepo.update(
              String(findInvetory._id),
              target,
            )
          : null;

      if (updated) {
        await this.writeThroughCanonicalInventory(updated);

        const friendFields = FRIEND_SNAPSHOT_EQUIP_KEYS.filter(
          (key) => updateDto[key] !== undefined,
        );

        if (friendFields.length > 0) {
          void this.socketService
            .emitFriendProfileChanged(user_id, [...friendFields])
            .catch((error) =>
              console.log('Failed to notify friends of equip change', error),
            );
        }
      }

      // update car config only if carUpdates is not empty
      // console.log('carUpdates', carUpdates);

      for (const { carAssetId, loadout } of carUpdates) {
        console.log('carAssetId', carAssetId);
        console.log('loadout', loadout);
        await this.carConfigService.updateByCarAssetId(
          user_id,
          carAssetId,
          loadout,
        );
      }

      return {
        message: 'Inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      let inventoryId: string | undefined;
      try {
        const existing = await this.playerInvetoryRepo.findByUserId(user_id, {
          _id: 1,
        });
        inventoryId = String(existing._id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      await this.playerInvetoryRepo.deleteByUserId(user_id);

      if (inventoryId) {
        await this.deleteInventoryCaches(inventoryId, user_id);
      } else {
        await this.invalidateDerivedInventoryCaches(user_id);
      }

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async createDeafultInvPayload(
    fromCache: boolean = true,
  ): Promise<UpdatePlayerInventoryDto> {
    //Get data from redis if exist
    if (fromCache) {
      const getDataFromRedis = await this.redisService.get(
        `playerInventoryData:defaultInventory`,
      );

      if (getDataFromRedis) {
        const data: UpdatePlayerInventoryDto = JSON.parse(getDataFromRedis);
        return data;
      }
    }

    const defaultAssets = await this.gameDataService.getAllDefaultAsset();

    const defaultInvPayload: UpdatePlayerInventoryDto = {};
    const payload = defaultInvPayload as InventoryFields;

    for (const field of INVENTORY_FIELDS) {
      payload[field.own] = [] as PlayerAssetDto[];
    }

    for (const asset of defaultAssets) {
      const field = FIELD_BY_TYPE.get(asset.assetRefId.assetType);

      if (!field) continue;

      (payload[field.own] as PlayerAssetDto[]).push({
        assetId: asset.assetRefId.assetId,
        isNew: false,
      });
    }

    for (const field of INVENTORY_FIELDS) {
      const owned = (payload[field.own] as PlayerAssetDto[]).sort(
        (a, b) => a.assetId - b.assetId,
      );
      payload[field.own] = owned;

      // Defaults stay unequipped for badges.
      if (!field.eqp || !field.defaultEquip || field.type === AssetType.BADGE) {
        continue;
      }

      if (owned.length < 1) continue;

      if (field.slots?.length) {
        // Fill slots left-to-right from owned (e.g. 5 default emotes → 5 slots).
        payload[field.eqp] = Object.fromEntries(
          field.slots.map((slot, index) => {
            owned[index].isNew = false;
            return [slot, owned[index]?.assetId ?? null];
          }),
        );
        continue;
      }

      const defaultEquippedAsset =
        owned.findIndex((asset) => asset.assetId === 0) !== -1
          ? 0
          : owned[0].assetId;

      payload[field.eqp] = defaultEquippedAsset;
      owned[0].isNew = false;
    }

    //Store data in redis for 4 hr
    await this.redisService.set(
      `playerInventoryData:defaultInventory`,
      defaultInvPayload,
      30 * 60 * 60,
    );

    return defaultInvPayload;
  }

  async create(userId: string): Promise<PlayerInventoryDocument> {
    let findInvetory: MongoEntity<PlayerInventory>;

    try {
      findInvetory = await this.playerInvetoryRepo.findByUserId(userId);

      if (findInvetory) {
        throw new BadRequestException('Player already have inventory!');
      }
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
    }

    try {
      const defaultInvPayload = await this.createDeafultInvPayload();

      const [createdInventory, _, __] = await Promise.all([
        this.playerInvetoryRepo.create({
          ...defaultInvPayload,
          userId,
        }),
        defaultInvPayload.ownCars && defaultInvPayload.ownCars.length > 0
          ? Promise.all(
              defaultInvPayload.ownCars.map((car) =>
                this.carConfigService.create({
                  userId,
                  assetId: car.assetId,
                }),
              ),
            )
          : Promise.resolve(),
        this.queueService.addJob(
          QueueName.GAME_DATA_TRXN,
          JobName.CREATE_DEFAULT_ASSET_TRXNS,
          { userId },
        ),
      ]);

      let inventory = createdInventory;

      if (
        typeof defaultInvPayload.eqpCar === 'number' &&
        (defaultInvPayload.eqpGlobalSkin === undefined ||
          defaultInvPayload.eqpGlobalSkin === null)
      ) {
        const defaultSkin = await this.assetDataService.getDefaultSkinAssetId(
          defaultInvPayload.eqpCar,
        );

        if (defaultSkin) {
          inventory = await this.playerInvetoryRepo.update(
            String(createdInventory._id),
            { eqpGlobalSkin: defaultSkin },
          );
        }
      }

      await this.writeThroughCanonicalInventory(inventory);

      return inventory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seed() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return { ok: true };
    }

    await Promise.all(findUsers.map((usr) => this.create(String(usr._id))));

    return { ok: true };
  }

  async seedEquippedItems() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return;
    }

    await Promise.all(
      findUsers.map((usr) =>
        this.updateByUserId(String(usr._id), {
          equipped_character: Math.floor(Math.random() * 2),
          equipped_avatar: Math.floor(Math.random() * 15),
          equipped_avatarFrame: Math.floor(Math.random() * 10),
          equipped_nameFrame: Math.floor(Math.random() * 10),
          equipped_title: Math.floor(Math.random() * 20),
          equipped_badges: {
            '1': Math.floor(Math.random() * 20),
            '2': Math.floor(Math.random() * 20),
            '3': Math.floor(Math.random() * 20),
          },
          equipped_playerEmotes: {
            '1': 0,
            '2': 1,
            '3': 2,
            '4': 3,
            '5': 4,
          },
          equipped_victorySpray: 0,
          equipped_companion: 0,
        }),
      ),
    );

    return { ok: true };
  }
}
