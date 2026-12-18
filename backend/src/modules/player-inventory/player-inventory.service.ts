import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ForbiddenException,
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
  OtherPlayerProfileDoc,
  PlayerAssetLocalized,
  PlayerAssetRes,
  PlayerCarRes,
  PlayerCarSkinProfileRes,
  PlayerCarSkinRes,
  PlayerCarThemeLoadout,
  PlayerInventoryByUser,
} from './types/player-inventory.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { RemoteConfigService } from '@/modules/config/config.service';
import {
  PLATE_TIERS_DEFAULTS,
  PlateTiersConfig,
} from '@/modules/config/keys/plate-tiers.schema';
import { plateTag } from './plate-tier';
import { earnedCodes } from '../store/front/earned-editions';
import { TIMED_SOURCES } from '../store/front/store-views';
import { rarityOfDisplay } from '../plates/plate-pricing';
import {
  isPreBf9Row,
  normalizeSlotRequest,
  slotForClient,
  type SlotOwnership,
} from '../car-config/utils/slot-empty.util';
import { UserService } from '../user/user.service';
import {
  PlayerAsset,
  PlayerInventory,
  PlayerInventoryDocument,
} from './schema/player-inventory.schema';
import {
  CAR_ACCESSORY_FIELDS,
  carSlotAssetIds,
  FIELD_BY_EQP_RES_KEY,
  FIELD_BY_TYPE,
  INVENTORY_FIELDS,
  InventoryField,
  type OwnFieldName,
  parseGarageFieldQuery,
  pickGarageFields,
  UnknownGarageFieldError,
} from './inventory.fields';
import {
  applyStarterKit,
  applyStarterLoadout,
  markDefaultSources,
  OWNERSHIP_SOURCE,
  STARTER_CARS,
  starterCarModelId,
  stampAcquired,
  starterStickerGrants,
  STARTER_LOADOUT_CODES,
  STICKER_SLOTS,
  starterStickerFields,
} from './starter-loadout';
import {
  UpdateCarConfigByUserItemDto,
  UpdatePlayerInvByUserDto,
} from './dto/update-player-inv-by-user.dto';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { ClientSession, Types } from 'mongoose';
import { CarConfigService } from '../car-config/car-config.service';
import {
  CarThemeLoadoutDto,
  CreateCarConfigDto,
  UpdateUserCarConfigDto,
} from '../car-config/dto/create-car-config.dto';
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
import { buildEquippedDecalsFromTheme } from '../car-config/utils/decal-placement.util';
import { kitItemsOf, kitLoadoutOf } from '../car-config/utils/kit-loadout.util';
import { DecalGeometry } from '../car/schemas/car.schema';
import { CarService } from '../car/car.service';
import { QueueService } from '@/modules/queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { SocketService } from '../socket/socket.service';
import { FriendProfileField } from '../user/types/user.type';
import { LocalizationService } from '../localization/localization.service';
import { ModuleRef } from '@nestjs/core';
import {
  FALLBACK_PLATE_COUNTRY,
  PLATE_COUNTRY_FROM,
  plateCountryFromRegion,
} from './plate-country';
import { LevelRewardService } from '../reward-grant/level-reward.service';
import { RenameCardStack } from '../rename-card/rename-card-stack.service';
import { RenameCardSource } from '../rename-card/schemas/rename-card-credit.schema';
import {
  DEFAULT_PLATE_ASSET_ID,
  PLATE_COUNTRIES,
  STARTER_CATALOG_CODES,
  catalogItem,
  packPhotosOf,
  photoPackOf,
  type CatalogItem,
} from '../catalog/catalog.data';
import { VipStatusService } from './vip-status.service';
import { isVipOnlyItem } from './vip-items';
import type {
  OwnedItemRes,
  OwnedItemsRes,
} from './types/player-inventory.type';

/** DTO equip keys that affect the friend-list snapshot. */
const FRIEND_SNAPSHOT_EQUIP_KEYS = [
  'equipped_avatarFrame',
  'equipped_nameFrame',
  'equipped_title',
] as const satisfies ReadonlyArray<
  Extract<keyof UpdatePlayerInvByUserDto, FriendProfileField>
>;

/** Car-config loadout keys accepted on each car_configs item. `eqpCarSkins` is the theme id. */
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
  'eqpPlateDecoration',
] as const satisfies ReadonlyArray<keyof UpdateUserCarConfigDto>;

type InventoryFields = Record<string, unknown>;

/** Update payload; keys may be field names or dot-notation slot paths. */
type InventoryUpdate = Record<string, unknown>;

type DefaultCarThemeConfig = Omit<CreateCarConfigDto, 'userId'>;

/**
 * New-account templates (starter list only, BF9 §39). New key names, so a
 * cached pre-BF9 template (the whole live-ops set) is never read again.
 */
const STARTER_INVENTORY_KEY = 'playerInventoryData:starterInventory';
const STARTER_THEMES_KEY = 'playerInventoryData:starterCarThemes';

@Injectable()
export class PlayerInventoryService implements OnModuleInit {
  private readonly logger = new Logger(PlayerInventoryService.name);

  constructor(
    private readonly playerInventoryRepo: PlayerInventoryRepository,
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
    @Inject(forwardRef(() => CarService))
    private readonly carService: CarService,
    private readonly queueService: QueueService,
    @Inject(forwardRef(() => SocketService))
    private readonly socketService: SocketService,
    private readonly localService: LocalizationService,
    private readonly moduleRef: ModuleRef,
  ) {}

  /** Precomputes default inventory and car-theme templates at startup. */
  async onModuleInit() {
    await Promise.all([
      this.createDefaultInvPayload(false),
      this.createDefaultCarThemePayloads(false),
    ]);
  }

  /** Converts Mongoose docs to plain objects for Redis write-through. */
  private toCacheDoc(doc: any) {
    if (!doc) return doc;
    if (typeof doc.toObject === 'function') {
      return doc.toObject({ depopulate: true });
    }
    return doc;
  }

  /** Clears per-language garage GET caches after inventory mutations. */
  private async invalidateDerivedInventoryCaches(userId: string) {
    await this.redisService.delLangKeys(`playerInventoryData:user:${userId}`);
  }

  /** Refreshes canonical Mongo inventory keys and busts derived garage views. */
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

  /** Removes Redis inventory keys on delete or account cleanup. */
  private async deleteInventoryCaches(id: string, userId: string) {
    await Promise.all([
      this.redisService.del(`playerInventoryData:${id}`),
      this.redisService.del(`playerInventoryData:user:mongo:${userId}`),
      this.invalidateDerivedInventoryCaches(userId),
    ]);
  }

  /** Loads raw inventory by Mongo id with optional Redis cache. */
  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:${id}`,
        );

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis) as MongoEntity<PlayerInventory>;
        }
      }

      const findInventory = await this.playerInventoryRepo.findById(
        id,
        projection,
      );

      if (!projection) {
        await this.redisService.set(`playerInventoryData:${id}`, findInventory);
      }

      return findInventory;
    } catch (error) {
      this.logger.error(`findById failed id=${id}: ${error}`);
      throw error;
    }
  }

  /** Localized display name from a prefetched catalog map. */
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

  /** A plate's display (code + number, English), as the plate tag reads it. */
  private plateDisplay(
    doc: MongoEntity<AssetData> | undefined,
    name: string,
    assetId: number,
  ): string {
    const names = (doc?.assetName ?? {}) as unknown as Record<string, string>;
    return names.en || name || String(assetId);
  }

  /** Reads `metaData.parentAssetId` for car-bound cosmetics. */
  private parentCarId(
    catalog: Map<string, MongoEntity<AssetData>>,
    assetType: AssetType,
    assetId: number,
  ): number {
    return (
      catalog.get(assetRefKey(assetType, assetId))?.metaData?.parentAssetId ?? 0
    );
  }

  /** Builds `{ assetId, assetName }` for friend-list equip snapshots. */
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

  /** Batch equip snapshot (avatar frames, title) for social UI. */
  async findEquippedByUserIds(
    userIds: string[],
    lang: Language = Language.ENGLISH,
  ): Promise<Map<string, EquippedInventoryDoc>> {
    if (userIds.length === 0) return new Map();

    const inventories = await this.playerInventoryRepo.findByUserIds(userIds, {
      userId: 1,
      eqpAvatar: 1,
      eqpAvatarFrame: 1,
      eqpNameFrame: 1,
      eqpTitle: 1,
    });

    const refs: AssetRef[] = [];
    for (const inventory of inventories) {
      if (inventory.eqpTitle != null) {
        refs.push({
          assetType: AssetType.PLAYER_TITLE,
          assetId: inventory.eqpTitle,
        });
      }
    }

    const catalog = await this.assetDataService.fetchFullDocs(refs);

    return new Map(
      inventories.map((inventory) => [
        String(inventory.userId),
        {
          eqpAvatar: inventory.eqpAvatar ?? 0,
          eqpAvatarFrame: inventory.eqpAvatarFrame ?? 0,
          eqpNameFrame: inventory.eqpNameFrame ?? 0,
          eqpTitle: this.toLocalizedNamed(
            inventory.eqpTitle,
            AssetType.PLAYER_TITLE,
            catalog,
            lang,
          ),
        },
      ]),
    );
  }

  /** Canonical Mongo inventory for a user (Redis-backed when uncached). */
  async findByUserIdMongoDoc(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<PlayerInventory>> {
    try {
      if (!projection && id && Types.ObjectId.isValid(id)) {
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:user:mongo:${id}`,
        );

        if (getDataFromRedis) {
          return JSON.parse(getDataFromRedis) as MongoEntity<PlayerInventory>;
        }
      }

      const findInventory = await this.playerInventoryRepo.findByUserId(
        id,
        projection,
      );

      if (!projection) {
        await this.redisService.set(
          `playerInventoryData:user:mongo:${id}`,
          findInventory,
        );
      }

      return findInventory;
    } catch (error) {
      this.logger.error(`findByUserIdMongoDoc failed userId=${id}: ${error}`);
      throw error;
    }
  }

  /** Reads the `own*` array for an inventory field definition. */
  private ownedOf(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
  ): PlayerAsset[] {
    return ((inventory as InventoryFields)[field.own] as PlayerAsset[]) ?? [];
  }

  /** Reads global equip slot value(s) for a field definition. */
  private equippedOf(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
  ): number | EquippedSlots | null {
    if (!field.eqp) return null;

    const value = (inventory as InventoryFields)[field.eqp];
    if (value === undefined || value === null) return null;

    return value as number | EquippedSlots;
  }

  /** Maps an owned asset to the client garage list item shape. */
  private toAssetRes(
    asset: PlayerAsset,
    assetType: AssetType,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
  ): PlayerAssetRes {
    const itemCode = catalog.get(assetRefKey(assetType, asset.assetId))
      ?.metaData?.itemCode;

    return {
      assetId: asset.assetId,
      assetUniqueId: `${assetType}${asset.assetId}`,
      assetName: this.catalogName(catalog, assetType, asset.assetId, lang),
      assetRarity:
        catalog.get(assetRefKey(assetType, asset.assetId))?.rarity ??
        AssetRarity.COMMON,
      ...(itemCode ? { itemCode } : {}),
      isNew: Boolean(asset.isNew),
      ...(asset.expiresAt != null ? { expiresAt: asset.expiresAt } : {}),
      ...(asset.seasonId != null ? { seasonId: asset.seasonId } : {}),
      // M15 ownership record (absent on pre-M15 rows).
      ...this.photoPackFields(assetType, asset.assetId),
      ...(asset.source ? { source: asset.source } : {}),
      ...(asset.acquiredAt ? { acquiredAt: asset.acquiredAt } : {}),
      ...(asset.country !== undefined ? { country: asset.country } : {}),
      // Registry plates (M20): their plate text; they have no catalog row.
      ...(asset.display ? { display: asset.display } : {}),
    };
  }

  /**
   * Build photos: their pack (PHO-001 Desert / -002 Racing / -003 Royal),
   * for the Garage Photos tab (Store Catalog; Ashish 2026-11-18).
   */
  private photoPackFields(
    assetType: AssetType,
    assetId: number,
  ): { packCode?: string; packName?: string } {
    if (assetType !== AssetType.PHOTO) return {};
    const pack = photoPackOf(assetId);
    return pack ? { packCode: pack.code, packName: pack.name } : {};
  }

  /** Garage list entry for an owned car model. */
  private toCarRes(
    car: PlayerAsset,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
  ): PlayerCarRes {
    return this.toAssetRes(car, AssetType.CAR_MODEL, catalog, lang);
  }

  /**
   * Normalizes car-config accessory slots for API responses: -1 = empty,
   * asset id 0 is a real item (BF9). A 0 on a pre-BF9 row (`preBf9`), or one
   * the owner does not own, reads as empty.
   */
  private toThemeLoadout(
    config?: Partial<CarConfig>,
    inventory?: SlotOwnership,
    preBf9 = false,
  ): PlayerCarThemeLoadout {
    return {
      eqpDecals: Array.isArray(config?.eqpDecals) ? config.eqpDecals : [],
      eqpRims: slotForClient(config, 'eqpRims', inventory, preBf9),
      eqpExhaustFx: slotForClient(config, 'eqpExhaustFx', inventory, preBf9),
      eqpUnderglow: slotForClient(config, 'eqpUnderglow', inventory, preBf9),
      eqpPlateNumber: config?.eqpPlateNumber ?? null,
      eqpDriftTail: slotForClient(config, 'eqpDriftTail', inventory, preBf9),
      eqpEngineSound: slotForClient(
        config,
        'eqpEngineSound',
        inventory,
        preBf9,
      ),
      eqpHornSound: slotForClient(config, 'eqpHornSound', inventory, preBf9),
      eqpPlateDecoration: slotForClient(
        config,
        'eqpPlateDecoration',
        inventory,
        preBf9,
      ),
    };
  }

  /** Owned skin row including parent car and merged theme loadout. */
  private toCarSkinRes(
    skin: PlayerAsset,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
    config?: MongoEntity<CarConfig>,
    inventory?: SlotOwnership,
  ): PlayerCarSkinRes {
    const carAssetId = this.parentCarId(
      catalog,
      AssetType.CAR_SKIN,
      skin.assetId,
    );

    return {
      ...this.toAssetRes(skin, AssetType.CAR_SKIN, catalog, lang),
      carAssetId,
      ...this.toThemeLoadout(config, inventory, isPreBf9Row(config)),
      defaultConfig: this.toThemeLoadout(
        config?.defaultConfig,
        inventory,
        isPreBf9Row(config),
      ),
    };
  }

  /** Public profile subset of a skin (omits defaultConfig snapshot). */
  private toEquippedSkinProfile(
    skin: PlayerAsset,
    catalog: Map<string, MongoEntity<AssetData>>,
    lang: Language,
    config?: MongoEntity<CarConfig>,
    inventory?: SlotOwnership,
  ): PlayerCarSkinProfileRes {
    const { defaultConfig: _defaultConfig, ...profile } = this.toCarSkinRes(
      skin,
      catalog,
      lang,
      config,
      inventory,
    );
    return profile;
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

  /** Assembles the full localized garage GET payload from Mongo + car configs. */
  private async toGaragePayload(
    inventory: Partial<PlayerInventory>,
    carConfigs: MongoEntity<CarConfig>[],
    lang: Language,
  ): Promise<PlayerInventoryByUser> {
    const catalog = await this.assetDataService.fetchFullDocs(
      this.collectCatalogRefs(inventory),
    );

    const configByTheme = new Map(
      carConfigs.map((config) => [
        `${config.carAssetId}:${config.skinAssetId}`,
        config,
      ]),
    );

    const data: PlayerInventoryByUser = {};

    for (const field of INVENTORY_FIELDS) {
      const owned = this.ownedOf(inventory, field);
      const equipped = this.equippedOf(inventory, field);

      if (field.type === AssetType.CAR_MODEL) {
        data[field.resOwn] = owned.map((car) =>
          this.toCarRes(car, catalog, lang),
        );
        data[field.resEqp as string] =
          typeof equipped === 'number' ? equipped : null;
        continue;
      }

      if (field.type === AssetType.CAR_SKIN) {
        data[field.resOwn] = owned.map((skin) => {
          const carAssetId = this.parentCarId(
            catalog,
            field.type,
            skin.assetId,
          );

          return this.toCarSkinRes(
            skin,
            catalog,
            lang,
            configByTheme.get(`${carAssetId}:${skin.assetId}`),
            inventory,
          );
        });

        if (field.resEqp) {
          data[field.resEqp] = typeof equipped === 'number' ? equipped : null;
        }
        continue;
      }

      // BF70 · TC-304: the Garage shows a pack's photos, not the pack.
      const shown = owned.filter(
        (asset) => !packPhotosOf(field.type, asset.assetId).length,
      );
      data[field.resOwn] = shown.map((asset) =>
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

  /** Client garage GET with language cache and optional field projection. */
  async findByUserId(
    id: string,
    lang?: Language,
    fields?: string,
  ): Promise<{ data: PlayerInventoryByUser | Partial<PlayerInventoryByUser> }> {
    try {
      let requested: Set<string> | null;
      try {
        requested = parseGarageFieldQuery(fields);
      } catch (error) {
        if (error instanceof UnknownGarageFieldError) {
          throw new BadRequestException(error.message);
        }
        throw error;
      }

      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      const cacheKey = `playerInventoryData:user:${id}:lang:${userLang}`;
      const getDataFromRedis = await this.redisService.get(cacheKey);

      let full: PlayerInventoryByUser;
      if (getDataFromRedis) {
        full = JSON.parse(getDataFromRedis) as PlayerInventoryByUser;
      } else {
        const [findInvetory, carConfigs] = await Promise.all([
          this.findByUserIdMongoDoc(id),
          this.carConfigService.findByUserId(id),
        ]);

        full = await this.toGaragePayload(
          findInvetory,
          carConfigs.data,
          userLang,
        );

        await this.redisService.set(cacheKey, full);
      }

      return {
        data: requested ? pickGarageFields(full, requested) : full,
      };
    } catch (error) {
      this.logger.error(error);
      throw error;
    }
  }

  /**
   * In-match sticker loadout (Chat #11–13, MF13): owned sticker codes and the
   * 5 equipped slots. An account that owns no sticker gets the Starter
   * Stickers here first (idempotent backfill; new accounts get them at
   * sign-up).
   */
  async findStickerLoadout(
    userId: string,
  ): Promise<{ data: { owned: string[]; equipped: (string | null)[] } }> {
    const granted = await this.playerInventoryRepo.grantStarterStickers(userId);
    if (granted) {
      await this.redisService.del(`playerInventoryData:user:mongo:${userId}`);
    }
    const doc = await this.playerInventoryRepo.findByUserId(userId, {
      stickerCodes: 1,
      stickerSlots: 1,
    });
    const owned = doc.stickerCodes ?? [];
    const slots = doc.stickerSlots ?? [];
    const equipped = Array.from({ length: STICKER_SLOTS }, (_, i) => {
      const code = slots[i] ?? null;
      return code && owned.includes(code) ? code : null;
    });
    return { data: { owned, equipped } };
  }

  /** View another player's level and equipped character/car theme. */
  async findOtherPlayerProfile(
    viewerId: string,
    playerId: string,
  ): Promise<{ data: OtherPlayerProfileDoc }> {
    try {
      if (!/^\d{10}$/.test(playerId)) {
        throw new BadRequestException('Invalid player id');
      }

      const [existing, viewerLang] = await Promise.all([
        this.userService.existsByPlayerId(playerId),
        this.gameSettingService.getUserLang(viewerId),
      ]);

      if (!existing) {
        throw new NotFoundException('User not found!');
      }

      const targetUserId = String(existing._id);

      const [userRes, inventory, carConfigs] = await Promise.all([
        this.userService.findById(targetUserId, false, viewerLang),
        this.findByUserIdMongoDoc(targetUserId),
        this.carConfigService.findByUserId(targetUserId),
      ]);

      if (!userRes?.data) {
        throw new NotFoundException('User not found!');
      }

      const equipped_character =
        typeof inventory.eqpCharacter === 'number'
          ? inventory.eqpCharacter
          : null;
      const equipped_car =
        typeof inventory.eqpCar === 'number' ? inventory.eqpCar : null;
      const equipped_globalSkin =
        typeof inventory.eqpGlobalSkin === 'number'
          ? inventory.eqpGlobalSkin
          : null;

      let owned_carSkins: PlayerCarSkinProfileRes | null = null;

      if (equipped_globalSkin !== null) {
        const catalog = await this.assetDataService.fetchFullDocs([
          { assetType: AssetType.CAR_SKIN, assetId: equipped_globalSkin },
        ]);
        const skinField = FIELD_BY_TYPE.get(AssetType.CAR_SKIN);
        const ownedSkin = skinField
          ? this.ownedOf(inventory, skinField).find(
              (skin) => skin.assetId === equipped_globalSkin,
            )
          : undefined;

        const carAssetId = this.parentCarId(
          catalog,
          AssetType.CAR_SKIN,
          equipped_globalSkin,
        );

        const config = carConfigs.data.find(
          (doc) =>
            doc.skinAssetId === equipped_globalSkin &&
            (carAssetId === 0 || doc.carAssetId === carAssetId),
        );

        owned_carSkins = this.toEquippedSkinProfile(
          ownedSkin ?? { assetId: equipped_globalSkin, isNew: false },
          catalog,
          viewerLang,
          config,
          inventory,
        );
      }

      return {
        data: {
          level: userRes.data.level,
          level_target: userRes.data.level_target,
          current_XP: userRes.data.totalXp,
          xpFillImage_Percentage: userRes.data.xpFillImage_Percentage,
          equipped_character,
          equipped_car,
          equipped_globalSkin,
          car_config: owned_carSkins,
        },
      };
    } catch (error) {
      this.logger.error(error);
      throw error;
    }
  }

  /** Internal/admin inventory patch with cache write-through. */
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
          throw new BadRequestException('Player inventory already exists!');
        }
      }

      const updated = await this.playerInventoryRepo.update(
        id,
        updatePlayerInventoryDto,
      );

      if (!updated) {
        throw new InternalServerErrorException(
          'Error occurred while updating inventory!',
        );
      }

      // Write-through canonical inventory docs; invalidate localized/derived views
      await this.writeThroughCanonicalInventory(updated);

      return updated;
    } catch (error) {
      this.logger.error(error);
      throw error;
    }
  }

  /**
   * Garage #8: the VIP Name Frame / Title equip only while VIP is active
   * (M16; the membership comes with M19 via VipStatusService).
   */
  private async assertVipEquip(
    userId: string,
    type: AssetType,
    assetId: number,
  ): Promise<void> {
    if (!isVipOnlyItem(type, assetId)) return;
    const vip = this.moduleRef.get(VipStatusService, { strict: false });
    if (vip && (await vip.isActive(userId))) return;
    throw new ForbiddenException({
      code: 'VIP_REQUIRED',
      message: 'Equips only while VIP is active.',
    });
  }

  /** Ensures the user owns an asset before equipping; returns the asset id. */
  private requireOwned(
    inventory: Partial<PlayerInventory>,
    field: InventoryField,
    assetId: number,
  ): number {
    const owned = this.ownedOf(inventory, field).find(
      (asset) => asset.assetId === assetId,
    );

    if (!owned) {
      throw new BadRequestException(
        `User does not own given ${field.resEqp ?? field.resOwn}!`,
      );
    }

    return owned.assetId;
  }

  /** Merges multi-slot equip requests (emotes) with validation per slot. */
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

  /** Clears `isNew` on owned rows when they are equipped (writes own* only if changed). */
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

  /** Extracts car-config loadout keys from a garage PATCH car_configs item. */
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

  /** Resolves skin → parent car from ownership and catalog compatibility rules. */
  private async resolveOwnedSkinTheme(
    inventory: Partial<PlayerInventory>,
    skinAssetId: number,
  ): Promise<{ carAssetId: number; skinAssetId: number }> {
    const skinField = FIELD_BY_TYPE.get(AssetType.CAR_SKIN);
    const carField = FIELD_BY_TYPE.get(AssetType.CAR_MODEL);

    if (!skinField || !carField) {
      throw new InternalServerErrorException('Inventory field map is missing!');
    }

    this.requireOwned(inventory, skinField, skinAssetId);

    const carAssetId = await this.assetDataService.getParentAssetId(
      AssetType.CAR_SKIN,
      skinAssetId,
    );

    if (carAssetId === undefined || carAssetId === null) {
      throw new BadRequestException(
        `Car skin ${skinAssetId} has no parent car!`,
      );
    }

    this.requireOwned(inventory, carField, carAssetId);

    if (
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

    return { carAssetId, skinAssetId };
  }

  /** Validates per-car accessory equips against ownership and car binding. */
  private async assertCarLoadout(
    inventory: Partial<PlayerInventory>,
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
            ).filter(
              // null / [] empty a slot; asset id 0 is a real item (BF9)
              (assetId) => typeof assetId === 'number' && assetId >= 0,
            );

      if (assetIds.length < 1) continue;

      for (const assetId of assetIds) {
        const isOwned = (owned[field.own] ?? []).some(
          (asset) => asset.assetId === assetId,
        );

        if (!isOwned) {
          throw new BadRequestException(
            `User does not own given ${field.type} ${assetId}!`,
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

  /** Clears `isNew` for accessories touched in a car loadout update. */
  private clearIsNewOnCarLoadout(
    inventory: Partial<PlayerInventory>,
    loadout: UpdateUserCarConfigDto,
    target: InventoryUpdate,
  ) {
    for (const field of CAR_ACCESSORY_FIELDS) {
      if (field.type === AssetType.CAR_SKIN) continue;

      const requested = (loadout as Record<string, unknown>)[
        field.car as string
      ];

      if (requested === undefined || requested === null) continue;

      const assetIds = (
        field.type === AssetType.DECAL
          ? (
              requested as Array<{
                decalAssetId: number;
              }>
            ).map((decal) => decal.decalAssetId)
          : field.multi
            ? (requested as number[])
            : [requested as number]
      ).filter((assetId) => typeof assetId === 'number' && assetId >= 0);

      this.clearIsNewOnEquip(inventory, field, assetIds, target);
    }
  }

  /** Merges loadout patches for the same car+skin theme within one request. */
  private upsertCarUpdate(
    carUpdates: Array<{
      carAssetId: number;
      loadout: UpdateUserCarConfigDto;
    }>,
    carAssetId: number,
    loadout: UpdateUserCarConfigDto,
  ) {
    const existing = carUpdates.find(
      (update) =>
        update.carAssetId === carAssetId &&
        update.loadout.eqpCarSkins === loadout.eqpCarSkins,
    );

    if (existing) {
      Object.assign(existing.loadout, loadout);
      return;
    }

    carUpdates.push({ carAssetId, loadout });
  }

  /** Garage equip PATCH: global slots, global skin, and per-theme car_configs. */
  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      // console.log('updateDto', updateDto);

      const findInvetory = await this.findByUserIdMongoDoc(user_id);
      const {
        car_configs,
        equipped_globalSkin,
        equipped_car: _ignoredEquippedCar,
        ...equipDto
      } = updateDto;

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
          // BF70 · TC-304: EQUIP on a photo pack puts on its first photo.
          const assetId = this.requireOwned(
            findInvetory,
            field,
            packPhotosOf(field.type, value as number)[0] ?? (value as number),
          );
          await this.assertVipEquip(user_id, field.type, assetId);
          target[field.eqp] = assetId;
          this.clearIsNewOnEquip(findInvetory, field, [assetId], target);
        }
      }

      if (equipped_globalSkin !== undefined && equipped_globalSkin !== null) {
        const skinField = FIELD_BY_TYPE.get(
          AssetType.CAR_SKIN,
        ) as InventoryField;
        const { carAssetId, skinAssetId } = await this.resolveOwnedSkinTheme(
          findInvetory,
          equipped_globalSkin,
        );

        target.eqpGlobalSkin = skinAssetId;
        target.eqpCar = carAssetId;
        this.clearIsNewOnEquip(findInvetory, skinField, [skinAssetId], target);
        this.upsertCarUpdate(carUpdates, carAssetId, {
          eqpCarSkins: skinAssetId,
        });
      }

      if (
        car_configs !== undefined &&
        car_configs !== null &&
        car_configs.length > 0
      ) {
        for (const item of car_configs) {
          if (item.eqpCarSkins === undefined || item.eqpCarSkins === null) {
            throw new BadRequestException(
              'eqpCarSkins is required to select which car theme to update!',
            );
          }

          const { carAssetId, skinAssetId } = await this.resolveOwnedSkinTheme(
            findInvetory,
            item.eqpCarSkins,
          );
          const loadout = normalizeSlotRequest(
            this.toCarConfigLoadout({
              ...item,
              eqpCarSkins: skinAssetId,
            }),
            findInvetory,
          );

          await this.assertCarLoadout(findInvetory, carAssetId, loadout);

          if (Object.keys(loadout).length > 0) {
            this.clearIsNewOnCarLoadout(findInvetory, loadout, target);
            this.upsertCarUpdate(carUpdates, carAssetId, loadout);
          }
        }
      }

      const updated =
        Object.keys(target).length > 0
          ? await this.playerInventoryRepo.update(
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
              this.logger.warn(
                `Failed to notify friends of equip change: ${error}`,
              ),
            );
        }
      }

      await Promise.all(
        carUpdates.map(async ({ carAssetId, loadout }) =>
          this.carConfigService.updateByCarAssetId(
            user_id,
            carAssetId,
            loadout,
          ),
        ),
      );

      const userLang = await this.gameSettingService.getUserLang(user_id);

      return {
        message: this.localService.translateByI18(
          'common.InventoryUpdatedSuccessfully',
          userLang,
        ),
      };
    } catch (error) {
      this.logger.error(error);
      throw error;
    }
  }

  /** Deletes inventory and clears Redis during account removal. */
  async deleteByUserId(user_id: string) {
    try {
      let inventoryId: string | undefined;
      try {
        const existing = await this.playerInventoryRepo.findByUserId(user_id, {
          _id: 1,
        });
        inventoryId = String(existing._id);
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      await this.playerInventoryRepo.deleteByUserId(user_id);

      if (inventoryId) {
        await this.deleteInventoryCaches(inventoryId, user_id);
      } else {
        await this.invalidateDerivedInventoryCaches(user_id);
      }

      return { status: true };
    } catch (error) {
      this.logger.error(error);
      throw error;
    }
  }

  /**
   * New-account inventory: the starter list only (Garage › Starter Loadout
   * "Default set rule"; BF9 §39, Ashish 2026-11-23): CHR-001, CAR-001 with
   * its model and Common kit (K1 Rims + K2 Neon Underglow, source `kit`),
   * NFR-S01 / TTL-S01 equipped and the default plate 4235. Stickers and the
   * free Rename Card are granted in `create`. Paid catalog items are never
   * part of it; the live-ops default set is QA only (`grantLiveOpsDefaultSet`).
   */
  async createDefaultInvPayload(
    fromCache: boolean = true,
  ): Promise<UpdatePlayerInventoryDto> {
    if (fromCache) {
      const cached = await this.redisService.get(STARTER_INVENTORY_KEY);
      if (cached) return JSON.parse(cached) as UpdatePlayerInventoryDto;
    }

    const payload: UpdatePlayerInventoryDto = {};
    const fields = payload as InventoryFields;
    for (const field of INVENTORY_FIELDS) {
      fields[field.own] = [] as PlayerAssetDto[];
    }

    const starterRows = await this.assetDataService.findActiveByItemCodes(
      STARTER_LOADOUT_CODES,
    );
    const applied = applyStarterLoadout(payload, starterRows);
    applyStarterKit(payload);
    markDefaultSources(payload);
    const missing = STARTER_LOADOUT_CODES.filter(
      (code) => !applied.includes(code),
    );
    if (missing.length) {
      this.logger.warn(
        `Starter loadout items missing from the catalog: ${missing.join(', ')}`,
      );
    }

    await this.redisService.set(STARTER_INVENTORY_KEY, payload);
    return payload;
  }

  /**
   * The live-ops default set (`gameData` source DEFAULT_SYSTEM, combos
   * expanded one level): owned lists only. Not granted to normal accounts
   * since BF9 §39; QA "grant all" uses it on dev / staging test accounts.
   */
  private async liveOpsDefaultPayload(): Promise<UpdatePlayerInventoryDto> {
    const defaultAssets = await this.gameDataService.getAllDefaultAsset(
      undefined,
      true,
    );

    const defaultInvPayload: UpdatePlayerInventoryDto = {};
    const payload = defaultInvPayload as InventoryFields;

    for (const field of INVENTORY_FIELDS) {
      payload[field.own] = [] as PlayerAssetDto[];
    }

    const comboChildIds: string[] = [];
    for (const asset of defaultAssets) {
      if (asset.assetRefId.assetType !== AssetType.COMBO) continue;
      for (const item of asset.comboItems ?? []) {
        comboChildIds.push(String(item.assetRefId));
      }
    }

    const childAssetsById =
      comboChildIds.length > 0
        ? await this.assetDataService.fetchFullDocsByMongoIds(comboChildIds)
        : new Map();

    const seen = new Set<string>();
    const skinParentById = new Map<number, number>();

    const addOwned = (
      assetType: AssetType,
      assetId: number,
      parentAssetId?: number,
    ) => {
      const field = FIELD_BY_TYPE.get(assetType);
      // Skip combo / currency / xp / any type without an own* field.
      if (!field) return;

      const key = `${assetType}:${assetId}`;
      if (seen.has(key)) return;
      seen.add(key);

      (payload[field.own] as PlayerAssetDto[]).push({
        assetId,
        isNew: false,
      });

      // Car skins need their linked car_model in ownCars (once per model).
      if (assetType === AssetType.CAR_SKIN) {
        if (parentAssetId !== undefined && parentAssetId !== null) {
          skinParentById.set(assetId, parentAssetId);
          addOwned(AssetType.CAR_MODEL, parentAssetId);
        }
      }
    };

    for (const asset of defaultAssets) {
      const type = asset.assetRefId.assetType;

      if (type === AssetType.COMBO) {
        // One-level expand only; nested combo children are skipped (no own* field).
        // Quantity is ignored — inventory cosmetics are owned once.
        for (const item of asset.comboItems ?? []) {
          const child = childAssetsById.get(String(item.assetRefId));
          if (!child) continue;
          addOwned(
            child.assetType,
            child.assetId,
            child.metaData?.parentAssetId,
          );
        }
        continue;
      }

      addOwned(
        type,
        asset.assetRefId.assetId,
        asset.assetRefId.metaData?.parentAssetId,
      );
    }

    for (const field of INVENTORY_FIELDS) {
      const owned = (payload[field.own] as PlayerAssetDto[]).sort(
        (a, b) => a.assetId - b.assetId,
      );
      payload[field.own] = owned;

      // Skip categories that do not auto-equip defaults.
      if (!field.eqp || !field.defaultEquip) {
        continue;
      }

      if (owned.length < 1) continue;

      if (field.slots?.length) {
        // Fill slots left-to-right from owned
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

    // Garage pointers follow the first sorted default skin (admin combo order
    // is not used — ownCarSkins is sorted by assetId). Parent car of that skin
    // becomes eqpCar so the pair is always a valid theme.
    const ownSkins = payload.ownCarSkins as PlayerAssetDto[];
    if (ownSkins.length > 0) {
      const firstSkinId = ownSkins[0].assetId;
      let parentCarId = skinParentById.get(firstSkinId);

      if (parentCarId === undefined) {
        parentCarId = await this.assetDataService.getParentAssetId(
          AssetType.CAR_SKIN,
          firstSkinId,
        );
      }

      defaultInvPayload.eqpGlobalSkin = firstSkinId;

      if (parentCarId !== undefined && parentCarId !== null) {
        defaultInvPayload.eqpCar = parentCarId;

        const ownCars = payload.ownCars as PlayerAssetDto[];
        if (!ownCars.some((car) => car.assetId === parentCarId)) {
          ownCars.push({ assetId: parentCarId, isNew: false });
          ownCars.sort((a, b) => a.assetId - b.assetId);
        }
      }
    }

    return defaultInvPayload;
  }

  /** Empty accessory slots for a new car theme template (null = empty, BF9). */
  private emptyThemeLoadout(): Required<CarThemeLoadoutDto> {
    return {
      eqpDecals: [],
      eqpRims: null,
      eqpExhaustFx: null,
      eqpUnderglow: null,
      eqpPlateNumber: null,
      eqpDriftTail: null,
      eqpEngineSound: null,
      eqpHornSound: null,
      eqpPlateDecoration: null,
    };
  }

  /**
   * New-account car-config rows: one per starter car (CAR-001) with its kit
   * pre-installed as both the loadout and the factory kit (Restore factory
   * kit installs K1 / K2; Car Instance & Kit #5, #8). Other slots are null
   * (stock, BF9). Cached.
   */
  private async createDefaultCarThemePayloads(
    fromCache = true,
  ): Promise<DefaultCarThemeConfig[]> {
    if (fromCache) {
      const cached = await this.redisService.get(STARTER_THEMES_KEY);
      if (cached) return JSON.parse(cached) as DefaultCarThemeConfig[];
    }

    const needsGeometry = STARTER_CARS.some((car) =>
      (car.kit ?? []).some((code) => catalogItem(code)?.kitSlot === 'decal'),
    );
    const cars = needsGeometry ? (await this.carService.findAll()).data : [];
    const themes: DefaultCarThemeConfig[] = [];
    for (const car of STARTER_CARS) {
      const carAssetId = starterCarModelId(car);
      if (carAssetId === null) continue;
      const geometry =
        cars.find((c) => c.assetId === carAssetId)?.defaultDecalGeometry ?? [];
      const loadout = {
        ...this.emptyThemeLoadout(),
        ...kitLoadoutOf(car, geometry),
      } as Required<CarThemeLoadoutDto>;
      themes.push({
        carAssetId,
        skinAssetId: car.assetId!,
        ...loadout,
        defaultConfig: { ...loadout, eqpDecals: [...loadout.eqpDecals] },
      });
    }

    await this.redisService.set(STARTER_THEMES_KEY, themes);
    return themes;
  }

  /**
   * Car-config rows of the live-ops default set (combos / skins). QA "grant
   * all" only since BF9 §39.
   */
  private async liveOpsDefaultThemes(): Promise<DefaultCarThemeConfig[]> {
    const defaultAssets = await this.gameDataService.getAllDefaultAsset(
      undefined,
      true,
    );
    const childIds = defaultAssets.flatMap((asset) =>
      asset.assetRefId.assetType === AssetType.COMBO
        ? (asset.comboItems ?? []).map((item) => String(item.assetRefId))
        : [],
    );
    const [childAssets, cars] = await Promise.all([
      childIds.length > 0
        ? this.assetDataService.fetchFullDocsByMongoIds(childIds)
        : Promise.resolve(new Map<string, MongoEntity<AssetData>>()),
      this.carService.findAll(),
    ]);

    // console.log('cars: ', JSON.stringify(cars.data, null, 2));

    const defaultGeometryByCar = new Map<number, DecalGeometry[]>(
      cars.data.map((car) => [car.assetId, car.defaultDecalGeometry ?? []]),
    );

    const byTheme = new Map<string, DefaultCarThemeConfig>();

    const addTheme = (
      skinAssetId: number,
      carAssetId: number | undefined,
      loadout: Required<CarThemeLoadoutDto>,
    ) => {
      if (carAssetId === undefined || carAssetId === null) return;
      const key = `${carAssetId}:${skinAssetId}`;
      if (byTheme.has(key)) return;

      const themeLoadout = { ...loadout, eqpUnderglow: null };
      byTheme.set(key, {
        carAssetId,
        skinAssetId,
        ...themeLoadout,
        defaultConfig: {
          ...themeLoadout,
          eqpDecals: [...loadout.eqpDecals],
        },
      });
    };

    for (const gameAsset of defaultAssets) {
      if (gameAsset.assetRefId.assetType === AssetType.CAR_SKIN) {
        addTheme(
          gameAsset.assetRefId.assetId,
          gameAsset.assetRefId.metaData?.parentAssetId,
          this.emptyThemeLoadout(),
        );
        continue;
      }

      if (gameAsset.assetRefId.assetType !== AssetType.COMBO) continue;

      const children = (gameAsset.comboItems ?? [])
        .map((item) => childAssets.get(String(item.assetRefId)))
        .filter((child): child is MongoEntity<AssetData> => Boolean(child));
      const loadout = this.emptyThemeLoadout();
      const comboHasDecals = children.some(
        (child) => child.assetType === AssetType.DECAL,
      );

      for (const child of children) {
        const field = FIELD_BY_TYPE.get(child.assetType);
        if (
          !field?.car ||
          child.assetType === AssetType.CAR_SKIN ||
          child.assetType === AssetType.DECAL ||
          // Underglow may be owned via combo, but never auto-equipped on
          // default themes — player equips it after account creation.
          child.assetType === AssetType.NEON_UNDERGLOW
        ) {
          continue;
        }

        (loadout as unknown as Record<string, number>)[field.car] =
          child.assetId;
      }

      const decalAssetIds = children
        .filter((child) => child.assetType === AssetType.DECAL)
        .map((child) => child.assetId);

      for (const skin of children.filter(
        (child) => child.assetType === AssetType.CAR_SKIN,
      )) {
        const carAssetId = skin.metaData?.parentAssetId;
        const themeLoadout = { ...loadout, eqpUnderglow: null };

        if (comboHasDecals && carAssetId !== undefined && carAssetId !== null) {
          themeLoadout.eqpDecals = buildEquippedDecalsFromTheme(
            decalAssetIds,
            defaultGeometryByCar.get(carAssetId) ?? [],
          );
        }

        addTheme(skin.assetId, carAssetId, themeLoadout);
      }
    }

    return [...byTheme.values()];
  }

  /** Creates inventory, default themes, and queues default asset audit trxns. */
  async create(userId: string): Promise<PlayerInventoryDocument> {
    try {
      const existing = await this.playerInventoryRepo.findByUserId(userId);

      if (existing) {
        throw new BadRequestException('Player already has inventory!');
      }
    } catch (error) {
      if (!(error instanceof NotFoundException)) {
        throw error;
      }
    }

    try {
      const [defaultInvPayload, defaultCarThemes] = await Promise.all([
        this.createDefaultInvPayload(),
        this.createDefaultCarThemePayloads(),
      ]);

      let createdInventory: PlayerInventoryDocument;
      const now = new Date();
      const carThemes = this.withStarterCarTheme(
        defaultCarThemes,
        defaultInvPayload,
      );

      try {
        const [created, ,] = await Promise.all([
          this.playerInventoryRepo.create({
            // Ownership record: source + date on every owned row (M15).
            ...stampAcquired({ ...defaultInvPayload }, now),
            // Starter Stickers S01–S12 owned, S01–S05 equipped (MF13).
            ...starterStickerFields(),
            stickerGrants: starterStickerGrants(now),
            userId,
          } as never),
          this.createStarterThemes(userId, carThemes),
          this.queueService.addJob(
            QueueName.GAME_DATA_TRXN,
            JobName.CREATE_DEFAULT_ASSET_TRXNS,
            { userId },
          ),
        ]);
        createdInventory = created;
      } catch (error) {
        // Unique userId race: another request won the insert.
        if (error instanceof ConflictException) {
          const existing = await this.playerInventoryRepo.findByUserId(userId);
          await this.writeThroughCanonicalInventory(existing);

          // Idempotent follow-up in case the winner crashed mid-create.
          await this.createStarterThemes(userId, carThemes);
          await this.queueService.addJob(
            QueueName.GAME_DATA_TRXN,
            JobName.CREATE_DEFAULT_ASSET_TRXNS,
            { userId },
          );
          await this.grantStarterRenameCard(userId);

          return existing as unknown as PlayerInventoryDocument;
        }
        throw error;
      }

      await this.writeThroughCanonicalInventory(createdInventory);
      // L1 level reward (now a Decal): granted once with the starter loadout.
      await this.grantStartLevelReward(userId);
      await this.grantStarterRenameCard(userId);

      return createdInventory;
    } catch (error) {
      this.logger.error(`create failed userId=${userId}: ${error}`);
      throw error;
    }
  }

  /**
   * Starter car-config rows, kit pre-installed (M17 kit path: unlike
   * `CarConfigService.create` it keeps the kit underglow). Idempotent: an
   * existing row is left as it is.
   */
  private async createStarterThemes(
    userId: string,
    themes: DefaultCarThemeConfig[],
  ): Promise<void> {
    if (!themes.length) return;
    for (const { carAssetId, skinAssetId, defaultConfig } of themes) {
      if (skinAssetId === undefined || skinAssetId === null) continue;
      await this.carConfigService.createKitConfigInSession(
        userId,
        carAssetId,
        skinAssetId,
        defaultConfig ?? {},
        null,
      );
    }
    await this.carConfigService.refreshUserCache(userId);
  }

  /**
   * QA "grant all" (BF9 §39): adds every item of the live-ops default set
   * the account does not own yet (source `qa`) and a car-config row for each
   * default car. The caller (`QaTestAccountService`) checks the environment
   * and the test-account flag first. Nothing already owned changes.
   * Returns how many rows were added per owned list and the new car rows.
   */
  async grantLiveOpsDefaultSet(
    userId: string,
    at: Date = new Date(),
  ): Promise<{ added: Record<string, number>; cars: number }> {
    const [payload, themes] = await Promise.all([
      this.liveOpsDefaultPayload(),
      this.liveOpsDefaultThemes(),
    ]);
    const fields = payload as InventoryFields;
    const added: Record<string, number> = {};
    for (const field of INVENTORY_FIELDS) {
      const ids = ((fields[field.own] as PlayerAssetDto[]) ?? []).flatMap(
        ({ assetId }) => [assetId, ...packPhotosOf(field.type, assetId)],
      );
      for (const assetId of ids) {
        const pushed = await this.playerInventoryRepo.pushOwnedIfAbsent(
          userId,
          field.own,
          {
            assetId,
            isNew: true,
            source: OWNERSHIP_SOURCE.QA,
            acquiredAt: at,
          },
          null,
        );
        if (pushed) added[field.own] = (added[field.own] ?? 0) + 1;
      }
    }
    let cars = 0;
    for (const { carAssetId, skinAssetId, defaultConfig } of themes) {
      if (skinAssetId === undefined || skinAssetId === null) continue;
      const created = await this.carConfigService.createKitConfigInSession(
        userId,
        carAssetId,
        skinAssetId,
        { ...(defaultConfig ?? {}), eqpUnderglow: null },
        null,
      );
      if (created) cars += 1;
    }
    await this.refreshCaches(userId);
    await this.carConfigService.refreshUserCache(userId);
    return { added, cars };
  }

  /**
   * The starter car (CAR-001) always gets its car-config theme row, even
   * when live-ops' default set does not list it (Car Instance & Kit #5).
   */
  private withStarterCarTheme(
    themes: DefaultCarThemeConfig[],
    payload: UpdatePlayerInventoryDto,
  ): DefaultCarThemeConfig[] {
    const skin = payload.eqpGlobalSkin;
    const car = payload.eqpCar;
    if (
      skin === undefined ||
      skin === null ||
      car === undefined ||
      car === null
    )
      return themes;
    if (themes.some((t) => t.skinAssetId === skin && t.carAssetId === car))
      return themes;
    const loadout = { ...this.emptyThemeLoadout(), eqpUnderglow: null };
    return [
      ...themes,
      {
        carAssetId: car,
        skinAssetId: skin,
        ...loadout,
        defaultConfig: { ...loadout, eqpDecals: [] },
      },
    ];
  }

  /**
   * L1 reward (Level Rewards: L1 Decals "First social reward"; MF13 / M15):
   * granted once per account through the level reward ledger (grant key
   * level_up:<user>:1). While L1 has a placeholder item id it is recorded
   * pending_catalog and lands when Ashish names it. Never blocks sign-up.
   */
  async grantStartLevelReward(userId: string): Promise<void> {
    try {
      // Looked up at run time: RewardGrantModule already imports this module.
      const levels = this.moduleRef.get(LevelRewardService, { strict: false });
      await levels.grantStartLevel(userId);
    } catch (error) {
      this.logger.error(
        `L1 reward grant failed userId=${userId}: ${String(error)}`,
      );
    }
  }

  /**
   * The starter Rename Card (Authentication #17 "every account starts with one
   * free Rename Card"; M21, Maulik §40): a stack of 1 with its audit row
   * (`starter:<userId>`, so a second call adds nothing). Never blocks sign-up.
   */
  async grantStarterRenameCard(userId: string): Promise<void> {
    try {
      // Looked up at run time, like the level rewards above.
      const stack = this.moduleRef.get(RenameCardStack, { strict: false });
      await stack.add({
        userId,
        qty: 1,
        source: RenameCardSource.STARTER,
        ref: `starter:${userId}`,
      });
    } catch (error) {
      this.logger.error(
        `starter Rename Card failed userId=${userId}: ${String(error)}`,
      );
    }
  }

  /**
   * BF10 (read side only): the live-ops Earned Edition roster (M21
   * `earned_editions`) as item ids; none when config can't be read.
   */
  async earnedEditionCodes(): Promise<ReadonlySet<string>> {
    try {
      const config = this.moduleRef.get(RemoteConfigService, { strict: false });
      return earnedCodes(await config.get('earned_editions'));
    } catch (error) {
      this.logger.warn(`earned_editions config unavailable: ${String(error)}`);
      return new Set<string>();
    }
  }

  /**
   * The `plate_tiers` config (Crown + Heritage lists for the plate tag,
   * Number Plate Economy #29); the GDD defaults when config can't be read.
   */
  async plateTierConfig(): Promise<PlateTiersConfig> {
    try {
      // Looked up at run time, like the level rewards above.
      const config = this.moduleRef.get(RemoteConfigService, { strict: false });
      return await config.get('plate_tiers');
    } catch (error) {
      this.logger.warn(`plate_tiers config unavailable: ${String(error)}`);
      return PLATE_TIERS_DEFAULTS;
    }
  }

  /**
   * Every owned item with its source and date (Garage #5 ownership record;
   * M15 GET /inventory/user/items). Pre-M15 rows show source "legacy".
   * Plates carry their tag (`tier`), worked out by the server.
   */
  async findOwnedItems(userId: string): Promise<{ data: OwnedItemsRes }> {
    const [doc, lang, plateTiers, earned] = await Promise.all([
      this.findByUserIdMongoDoc(userId),
      this.gameSettingService.getUserLang(userId),
      this.plateTierConfig(),
      this.earnedEditionCodes(),
    ]);
    const stickerCodes = doc.stickerCodes ?? [];
    const stickerRefs = stickerCodes
      .map((code) => catalogItem(code))
      .filter((item) => item?.assetId !== null && item?.assetId !== undefined)
      .map((item) => ({
        assetType: AssetType.STICKER,
        assetId: item!.assetId!,
      }));
    const catalog = await this.assetDataService.fetchFullDocs([
      ...this.collectCatalogRefs(doc),
      ...stickerRefs,
    ]);
    const row = (type: AssetType, assetId: number) =>
      catalog.get(assetRefKey(type, assetId));

    const items: OwnedItemRes[] = [];
    for (const field of INVENTORY_FIELDS) {
      const equipped = this.equippedOf(doc, field);
      for (const asset of this.ownedOf(doc, field)) {
        // BF70 · TC-304: the Garage lists a pack's photos, not the pack.
        if (packPhotosOf(field.type, asset.assetId).length) continue;
        const found = row(field.type, asset.assetId);
        const isEquipped =
          typeof equipped === 'number'
            ? equipped === asset.assetId
            : equipped !== null &&
              Object.values(equipped).includes(asset.assetId);
        // Registry plates (M20) carry their own display; no catalog row.
        const name =
          asset.display ||
          this.catalogName(catalog, field.type, asset.assetId, lang);
        const isPlate = field.type === AssetType.NUMBER_PLATE_NUMBER;
        const itemCode = found?.metaData?.itemCode ?? null;
        items.push({
          itemCode,
          assetType: field.type,
          assetId: asset.assetId,
          name,
          // A plate with no catalog rarity (registry plates) takes its Plate
          // Tiers seal from its class (§36 4b: V 8 is Crown → Royal).
          rarity:
            found?.rarity ??
            (isPlate
              ? rarityOfDisplay(
                  this.plateDisplay(found, name, asset.assetId),
                  plateTiers,
                  { isDefault: asset.assetId === DEFAULT_PLATE_ASSET_ID },
                )
              : null),
          source: asset.source ?? 'legacy',
          acquiredAt: asset.acquiredAt ?? null,
          isNew: Boolean(asset.isNew),
          equipped: Boolean(field.eqp) && isEquipped,
          // The catalog flag or the live-ops roster (BF10; the Garage's Earned tag)
          earnedEdition:
            Boolean(found?.metaData?.earnedEdition) ||
            (itemCode !== null && earned.has(itemCode)),
          ...this.photoPackFields(field.type, asset.assetId),
          ...(field.type === AssetType.NUMBER_PLATE_NUMBER
            ? {
                country: asset.country ?? null,
                ...(asset.assetId === DEFAULT_PLATE_ASSET_ID
                  ? { countryFrom: asset.countryFrom ?? null }
                  : {}),
                defaultPlate: asset.assetId === DEFAULT_PLATE_ASSET_ID,
                tier: plateTag(
                  this.plateDisplay(found, name, asset.assetId),
                  plateTiers,
                  { isDefault: asset.assetId === DEFAULT_PLATE_ASSET_ID },
                ),
              }
            : {}),
        });
      }
    }

    const grants = new Map(
      (doc.stickerGrants ?? []).map((grant) => [grant.code, grant]),
    );
    const slots = doc.stickerSlots ?? [];
    for (const code of stickerCodes) {
      const item = catalogItem(code);
      const grant = grants.get(code);
      const starter = STARTER_CATALOG_CODES.includes(code);
      const assetId = item?.assetId ?? null;
      items.push({
        itemCode: code,
        assetType: AssetType.STICKER,
        assetId,
        name:
          assetId !== null
            ? this.catalogName(catalog, AssetType.STICKER, assetId, lang)
            : code,
        rarity: item?.rarity ?? null,
        source:
          grant?.source ?? (starter ? OWNERSHIP_SOURCE.STARTER : 'legacy'),
        acquiredAt:
          grant?.acquiredAt ?? (starter ? (doc.createdAt ?? null) : null),
        isNew: false,
        equipped: slots.includes(code),
        earnedEdition: false,
      });
    }

    const skin = doc.eqpGlobalSkin ?? null;
    return {
      data: {
        items,
        total: items.length,
        // The driven car is server state (Garage; Room R34): the race and
        // the profile (M09) read it (also equipped_globalSkin on the garage).
        selectedCar: {
          carSkinAssetId: skin,
          carModelAssetId: doc.eqpCar ?? null,
          itemCode:
            skin !== null
              ? (row(AssetType.CAR_SKIN, skin)?.metaData?.itemCode ?? null)
              : null,
        },
      },
    };
  }

  /**
   * Sets the country of the shared default plate 4235, the only plate whose
   * country may change (Number Plate Economy #3, #5). Bought plates keep the
   * country they were bought for.
   */
  async setDefaultPlateCountry(
    userId: string,
    country: string,
  ): Promise<{ data: { assetId: number; country: string } }> {
    if (!PLATE_COUNTRIES.includes(country)) {
      throw new BadRequestException(`Unknown plate country: ${country}`);
    }
    const doc = await this.playerInventoryRepo.setPlateCountry(
      userId,
      DEFAULT_PLATE_ASSET_ID,
      country,
      PLATE_COUNTRY_FROM.CAPTAIN,
    );
    if (!doc) {
      throw new NotFoundException('DEFAULT_PLATE_NOT_OWNED');
    }
    await this.writeThroughCanonicalInventory(doc);
    return { data: { assetId: DEFAULT_PLATE_ASSET_ID, country } };
  }

  /**
   * The device region sent after sign-up / login (Number Plate Economy #3;
   * Ashish §22 #3): the default plate takes the region's GCC country, else
   * UAE, but only while its country is unset or still a default. A region
   * or Captain country is kept (`applied: false`).
   */
  async applyDeviceRegion(
    userId: string,
    region: string,
  ): Promise<{ data: { assetId: number; country: string; applied: boolean } }> {
    const country = plateCountryFromRegion(region);
    const updated = await this.playerInventoryRepo.setPlateCountryFromRegion(
      userId,
      DEFAULT_PLATE_ASSET_ID,
      country,
      [PLATE_COUNTRY_FROM.DEFAULT, PLATE_COUNTRY_FROM.MIGRATION],
      PLATE_COUNTRY_FROM.REGION,
    );
    if (updated) {
      await this.writeThroughCanonicalInventory(updated);
      return {
        data: { assetId: DEFAULT_PLATE_ASSET_ID, country, applied: true },
      };
    }
    const doc = await this.playerInventoryRepo.findByUserId(userId, {
      ownPlateNumbers: 1,
    });
    const plate = (doc.ownPlateNumbers ?? []).find(
      (p) => p.assetId === DEFAULT_PLATE_ASSET_ID,
    );
    if (!plate) {
      throw new NotFoundException('DEFAULT_PLATE_NOT_OWNED');
    }
    return {
      data: {
        assetId: DEFAULT_PLATE_ASSET_ID,
        country: plate.country ?? FALLBACK_PLATE_COUNTRY,
        applied: false,
      },
    };
  }

  /** Saves the 5 sticker slots (validated by GarageEquipService; M16). */
  async saveStickerSlots(
    userId: string,
    slots: (string | null)[],
  ): Promise<void> {
    const doc = await this.playerInventoryRepo.setStickerSlots(userId, slots);
    if (!doc) throw new NotFoundException('Player inventory not found!');
    await this.writeThroughCanonicalInventory(doc);
  }

  /** Writes identity slots / the VIP revert record (GarageEquipService; M16). */
  async saveIdentity(
    userId: string,
    set: Record<string, unknown>,
  ): Promise<void> {
    const doc = await this.playerInventoryRepo.setIdentity(userId, set);
    if (!doc) throw new NotFoundException('Player inventory not found!');
    await this.writeThroughCanonicalInventory(doc);
  }

  /** Adds stickers by STK code with source + date (grant path; M15). */
  async grantStickers(
    userId: string,
    stickers: { code: string; source: string }[],
    at: Date,
  ): Promise<void> {
    const doc = await this.playerInventoryRepo.grantStickers(
      userId,
      stickers,
      at,
    );
    if (doc) await this.writeThroughCanonicalInventory(doc);
  }

  /** M17 purchase grant: owned lists on the purchase transaction's session. */
  ownedSnapshot(
    userId: string,
    session: ClientSession | null,
  ): Promise<Record<string, unknown> | null> {
    return this.playerInventoryRepo.ownedSnapshot(userId, session);
  }

  /** M17 purchase grant: one owned row unless already owned (true = added). */
  pushOwnedIfAbsent(
    userId: string,
    field: string,
    asset: Record<string, unknown> & { assetId: number },
    session: ClientSession | null,
  ): Promise<boolean> {
    return this.playerInventoryRepo.pushOwnedIfAbsent(
      userId,
      field,
      asset,
      session,
    );
  }

  /**
   * BF71: gives one owned row (true = added now). Safe to repeat. A row held
   * only for a rental or Test Drive becomes the player's (Car Trial #9).
   * The caller refreshes the caches (`refreshCaches`).
   */
  async giveOwned(
    userId: string,
    field: OwnFieldName,
    assetId: number,
    source: string,
    at: Date,
  ): Promise<boolean> {
    return (
      (await this.playerInventoryRepo.pushOwnedIfAbsent(
        userId,
        field,
        { assetId, isNew: true, source, acquiredAt: at },
        null,
      )) ||
      (await this.playerInventoryRepo.claimTimedRow(
        userId,
        field,
        assetId,
        TIMED_SOURCES,
        { source, acquiredAt: at },
        null,
      ))
    );
  }

  /**
   * BF71: the kit of a car given as a reward: its kit items (source `kit`) and
   * the car's loadout with the kit installed, also as the factory kit, as the
   * Store purchase does (Car Instance & Kit #5, #8). An existing loadout stays.
   * The caller refreshes the inventory and car-config caches.
   */
  async giveCarKit(
    userId: string,
    car: CatalogItem,
    modelAssetId: number,
    at: Date,
  ): Promise<void> {
    const kit = kitItemsOf(car);
    for (const item of kit) {
      const own = FIELD_BY_TYPE.get(item.type!)?.own;
      if (own) {
        await this.giveOwned(
          userId,
          own,
          item.assetId!,
          OWNERSHIP_SOURCE.KIT,
          at,
        );
      }
    }
    const cars = kit.some((item) => item.kitSlot === 'decal')
      ? (await this.carService.findAll()).data
      : [];
    await this.carConfigService.createKitConfigInSession(
      userId,
      modelAssetId,
      car.assetId!,
      kitLoadoutOf(
        car,
        cars.find((c) => c.assetId === modelAssetId)?.defaultDecalGeometry ??
          [],
      ),
      null,
    );
  }

  /** G07: a rented / test-driven row becomes permanent (buy mid-term, Car Trial #9). */
  claimTimedRow(
    userId: string,
    field: string,
    assetId: number,
    timedSources: readonly string[],
    set: { source: string; acquiredAt: Date },
    session: ClientSession | null,
  ): Promise<boolean> {
    return this.playerInventoryRepo.claimTimedRow(
      userId,
      field,
      assetId,
      timedSources,
      set,
      session,
    );
  }

  /** G07: the rows a rental / test drive added leave again (Car Trial #8). */
  pullTimedRows(
    userId: string,
    rows: readonly { field: string; assetId: number }[],
    source: string,
  ): Promise<number> {
    return this.playerInventoryRepo.pullTimedRows(userId, rows, source);
  }

  /** M17 purchase grant: one sticker by STK code (true = added). */
  pushStickerIfAbsent(
    userId: string,
    code: string,
    source: string,
    at: Date,
    session: ClientSession | null,
  ): Promise<boolean> {
    return this.playerInventoryRepo.pushStickerIfAbsent(
      userId,
      code,
      source,
      at,
      session,
    );
  }

  /** After a committed write made outside this service (M17 purchase): re-cache. */
  async refreshCaches(userId: string): Promise<void> {
    const doc = await this.playerInventoryRepo
      .findByUserId(userId)
      .catch(() => null);
    if (doc) await this.writeThroughCanonicalInventory(doc);
  }

  /** Ensures every user has an inventory document. */
  async seed() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return { ok: true };
    }

    await Promise.all(findUsers.map((usr) => this.create(String(usr._id))));

    return { ok: true };
  }

  /** Dev helper: randomizes equipped cosmetics for all users. */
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

  /** SET-14 data export hook (Legal Rule 2): this Captain's rows. */
  exportRows(userId: string): Promise<unknown[]> {
    return this.playerInventoryRepo.findForExport(userId);
  }
}
