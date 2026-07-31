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
  EquippedSlots,
  EquippedSlotsRes,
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
  FIELD_BY_OWN_RES_KEY,
  FIELD_BY_TYPE,
  INVENTORY_FIELDS,
  InventoryField,
} from './inventory.fields';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfigService } from '../car-config/car-config.service';
import { AssetNameIndex, AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { CarConfig } from '../car-config/schema/car-config.schema';
import { QueueService } from '@/modules/queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';

type InventoryFields = Record<string, unknown>;

/** Update payload; keys may be field names or dot-notation slot paths. */
type InventoryUpdate = Record<string, unknown>;

@Injectable()
export class PlayerInventoryService implements OnModuleInit {
  constructor(
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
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
    await Promise.all([
      this.redisService.delPattern(`playerInventoryData:user:full:${userId}:*`),
      this.redisService.delPattern(`playerInventoryData:user:${userId}:*`),
      this.redisService.delPattern(
        `playerInventoryData:equipped:user:${userId}:lang:*`,
      ),
    ]);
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

  getLocalizedAssetInfo = (
    ast: PlayerAsset,
    lang: Language,
  ): PlayerAssetLocalized => {
    let response: PlayerAssetLocalized = {
      assetType: ast.assetType,
      assetId: ast.assetId,
    };

    if (ast.assetName) {
      response.assetName = this.localService.translate(ast.assetName, lang);
    }

    return response;
  };

  async findByUserIdFullDoc(
    id: string,
    lang: Language = Language.ENGLISH,
    projection?: MongoProjection,
  ): Promise<Partial<PlayerInventoryDocType>> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:user:full:${id}:lang:${lang}`,
        );

        if (getDataFromRedis) {
          const data: Partial<PlayerInventoryDocType> =
            JSON.parse(getDataFromRedis);

          return data;
        }
      }

      const findInvetory = await this.playerInvetoryRepo.findByUserId(
        id,
        projection,
      );

      let data: Partial<PlayerInventoryDocType> = {};

      let { _id, userId, createdAt, updatedAt, ...rest } = findInvetory;

      Object.entries(rest).map(([key, val]) => {
        if (val === undefined) data[key] = undefined;
        if (val === null) data[key] = null;

        if (Array.isArray(val)) {
          data[key] =
            val.length < 1
              ? []
              : val.map((ast) => this.getLocalizedAssetInfo(ast, userLang));
        } else if (key !== 'eqpBadges') {
          data[key] = val
            ? this.getLocalizedAssetInfo(val as PlayerAsset, userLang)
            : null;
        } else if (key === 'eqpBadges') {
          data[key] = {
            1: val[1] ? this.getLocalizedAssetInfo(val[1], userLang) : null,
            2: val[2] ? this.getLocalizedAssetInfo(val[2], userLang) : null,
            3: val[3] ? this.getLocalizedAssetInfo(val[3], userLang) : null,
          };
        }
      });

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerInventoryData:user:full:${id}:lang:${lang}`,
          data,
        );
      }

      data = removeUndefined(data);

      return data;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findEquippedByUserIds(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, Partial<PlayerInventoryDocType>>> {
    if (userIds.length === 0) return new Map();

    const inventories = await this.playerInvetoryRepo.findByUserIds(userIds, {
      userId: 1,
      eqpAvatarFrame: 1,
      eqpNameFrame: 1,
      eqpTitle: 1,
      eqpBadges: 1,
    });

    return new Map(
      inventories.map((inventory) => {
        const localize = (asset?: PlayerAsset | null) =>
          asset ? this.getLocalizedAssetInfo(asset, lang) : null;

        return [
          String(inventory.userId),
          {
            eqpAvatarFrame: localize(inventory.eqpAvatarFrame),
            eqpNameFrame: localize(inventory.eqpNameFrame),
            eqpTitle: localize(inventory.eqpTitle),
            eqpBadges: {
              1: localize(inventory.eqpBadges?.[1]),
              2: localize(inventory.eqpBadges?.[2]),
              3: localize(inventory.eqpBadges?.[3]),
            },
          },
        ];
      }),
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
  ): PlayerAsset | EquippedSlots | null {
    if (!field.eqp) return null;

    return (
      ((inventory as InventoryFields)[field.eqp] as
        | PlayerAsset
        | EquippedSlots) ?? null
    );
  }

  private toAssetRes(
    asset: PlayerAsset,
    names: AssetNameIndex,
  ): PlayerAssetRes {
    return {
      assetId: asset.assetId,
      assetName: names[asset.assetId] ?? '',
      isNew: Boolean(asset.isNew),
    };
  }

  private toCarRes(
    car: PlayerAsset,
    names: AssetNameIndex,
    config?: MongoEntity<CarConfig>,
  ): PlayerCarRes {
    const loadout: Record<string, number | number[]> = {};

    for (const accessory of CAR_ACCESSORY_FIELDS) {
      const slot = accessory.car as string;
      const stored = config
        ? (config as unknown as InventoryFields)[slot]
        : undefined;

      loadout[slot] = (stored ?? (accessory.multi ? [] : 0)) as
        | number
        | number[];
    }

    return {
      ...this.toAssetRes(car, names),
      ...loadout,
    } as PlayerCarRes;
  }

  /**
   * Localized names are only needed for categories the player actually has,
   * so an empty inventory costs no catalog lookups.
   */
  private async resolveNameIndexes(
    inventory: Partial<PlayerInventory>,
    lang: Language,
  ): Promise<Map<AssetType, AssetNameIndex>> {
    const needed = INVENTORY_FIELDS.filter(
      (field) =>
        this.ownedOf(inventory, field).length > 0 ||
        Boolean(this.equippedOf(inventory, field)),
    );

    const indexes = await Promise.all(
      needed.map(
        async (field) =>
          [
            field.type,
            await this.assetDataService.getNameIndex(field.type, lang),
          ] as const,
      ),
    );

    return new Map(indexes);
  }

  private async toGaragePayload(
    inventory: Partial<PlayerInventory>,
    carConfigs: MongoEntity<CarConfig>[],
    lang: Language,
  ): Promise<PlayerInvetoryByUser> {
    const [nameIndexes, skinCompat] = await Promise.all([
      this.resolveNameIndexes(inventory, lang),
      this.assetDataService.getCompatIndex(AssetType.CAR_SKIN),
    ]);

    const configByCar = new Map(
      carConfigs.map((config) => [config.assetId, config]),
    );

    const data: PlayerInvetoryByUser = {};

    for (const field of INVENTORY_FIELDS) {
      const names = nameIndexes.get(field.type) ?? {};
      const owned = this.ownedOf(inventory, field);
      const equipped = this.equippedOf(inventory, field);

      if (field.type === AssetType.CAR_MODEL) {
        const cars = owned.map((car) =>
          this.toCarRes(car, names, configByCar.get(car.assetId)),
        );

        data[field.resOwn] = cars;
        data[field.resEqp as string] = equipped
          ? (cars.find(
              (car) => car.assetId === (equipped as PlayerAsset).assetId,
            ) ??
            this.toCarRes(
              equipped as PlayerAsset,
              names,
              configByCar.get((equipped as PlayerAsset).assetId),
            ))
          : null;

        continue;
      }

      data[field.resOwn] = owned.map((asset) =>
        field.carBound
          ? {
              ...this.toAssetRes(asset, names),
              carAssetId: skinCompat[asset.assetId] ?? 0,
            }
          : this.toAssetRes(asset, names),
      );

      if (!field.resEqp) continue;

      if (field.slots) {
        const slots = (equipped ?? {}) as EquippedSlots;

        data[field.resEqp] = Object.fromEntries(
          field.slots.map((slot) => [
            slot,
            slots[slot] ? this.toAssetRes(slots[slot], names) : null,
          ]),
        ) as EquippedSlotsRes;
      } else {
        data[field.resEqp] = equipped
          ? this.toAssetRes(equipped as PlayerAsset, names)
          : null;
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
  ): PlayerAsset {
    const owned = this.ownedOf(inventory, field).find(
      (asset) => asset.assetId === assetId,
    );

    if (!owned) {
      throw new BadRequestException(
        `User do not own given ${field.resEqp ?? field.resOwn}!`,
      );
    }

    return owned;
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

  /** Clears `isNew` on the listed owned assets and on their equipped copies. */
  private applyMarkSeen(
    inventory: Partial<PlayerInventory>,
    markSeen: Record<string, number[]>,
    target: InventoryUpdate,
  ) {
    for (const [resOwn, assetIds] of Object.entries(markSeen)) {
      const field = FIELD_BY_OWN_RES_KEY.get(resOwn);

      if (!field) {
        throw new BadRequestException(`Unknown owned field ${resOwn}!`);
      }

      const seen = new Set(assetIds);

      target[field.own] = this.ownedOf(inventory, field).map((asset) =>
        seen.has(asset.assetId) && asset.isNew
          ? { ...asset, isNew: false }
          : asset,
      );

      if (!field.eqp) continue;

      const equipped = this.equippedOf(inventory, field);
      if (!equipped) continue;

      if (field.slots) {
        const slots = equipped as EquippedSlots;

        for (const slot of field.slots) {
          const asset = slots[slot];

          if (asset && seen.has(asset.assetId)) {
            target[`${field.eqp}.${slot}`] = { ...asset, isNew: false };
          }
        }
      } else {
        const asset = equipped as PlayerAsset;

        if (seen.has(asset.assetId)) {
          target[field.eqp] = { ...asset, isNew: false };
        }
      }
    }
  }

  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      const findInvetory = await this.findByUserIdMongoDoc(user_id);

      const target: InventoryUpdate = {};

      for (const [key, value] of Object.entries(updateDto)) {
        if (value === undefined || value === null || key === 'markSeen') {
          continue;
        }

        const field = FIELD_BY_EQP_RES_KEY.get(key);

        if (!field?.eqp) {
          throw new BadRequestException(`${key} can not be equipped!`);
        }

        if (field.slots) {
          const slots = this.buildEquipSlots(
            findInvetory,
            field,
            value as Record<string, number | null>,
          );

          for (const [slot, asset] of Object.entries(slots)) {
            target[`${field.eqp}.${slot}`] = asset;
          }
        } else {
          target[field.eqp] = this.requireOwned(
            findInvetory,
            field,
            value as number,
          );
        }
      }

      if (updateDto.markSeen) {
        this.applyMarkSeen(findInvetory, updateDto.markSeen, target);
      }

      const updated = await this.playerInvetoryRepo.update(
        String(findInvetory._id),
        target,
      );

      if (updated) {
        await this.writeThroughCanonicalInventory(updated);
      }

      return {
        message: 'Inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const findInvetory = await this.findById(id, { _id: 1, userId: 1 });

      await this.playerInvetoryRepo.delete(id);
      await this.deleteInventoryCaches(
        String(findInvetory._id),
        String(findInvetory.userId),
      );

      return {
        message: 'Player inventory deleted successfully',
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

      if (field.eqp && field.defaultEquip && owned.length > 0) {
        payload[field.eqp] = owned[0];
      }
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
      let defaultInvPayload = await this.createDeafultInvPayload();

      const [createdInventory, _] = await Promise.all([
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

      await this.writeThroughCanonicalInventory(createdInventory);

      return createdInventory;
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
          equipped_avatarFrame: Math.floor(Math.random() * 10),
          equipped_character: Math.floor(Math.random() * 1),
          equipped_nameFrame: Math.floor(Math.random() * 10),
          equipped_title: Math.floor(Math.random() * 20),
          equipped_badges: {
            '1': Math.floor(Math.random() * 20),
            '2': Math.floor(Math.random() * 20),
            '3': Math.floor(Math.random() * 20),
          },
        }),
      ),
    );

    return { ok: true };
  }
}
