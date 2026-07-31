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
  PlayerAssetLocalized,
  PlayerCarData,
  PlayerCarSkinData,
  PlayerInventoryDocType,
  PlayerInvetoryByUser,
} from './types/player-inventory.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import {
  EquipAssetField,
  EquippedBadges,
  OwnAssetFieldName,
  OwnedAssetField,
  PlayerAsset,
  PlayerInventory,
  PlayerInventoryDocument,
} from './schema/player-inventory.schema';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfigService } from '../car-config/car-config.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { QueueService } from '@/modules/queue/queue.service';
import { JobName, QueueName } from '../queue/queue.constants';
import { SocketService } from '../socket/socket.service';
import { FriendProfileField } from '../user/types/user.type';

const FRIEND_SNAPSHOT_EQUIP_FIELDS = [
  'equipped_avatarFrame',
  'equipped_nameFrame',
  'equipped_title',
  'equipped_badges',
] as const satisfies readonly FriendProfileField[];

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
    private readonly localService: LocalizationService,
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
          // console.log('From redis');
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

  async findByUserId(
    id: string,
    lang?: Language,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<PlayerInvetoryByUser> }> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      if (!projection) {
        //Get data from redis if exist
        const getDataFromRedis = await this.redisService.get(
          `playerInventoryData:user:${id}:lang:${userLang}`,
        );

        if (getDataFromRedis) {
          // console.log('From redis');
          const data: PlayerInvetoryByUser = JSON.parse(getDataFromRedis);

          return {
            data,
          };
        }
      }

      const [findInvetory, carConfigs] = await Promise.all([
        this.playerInvetoryRepo.findByUserId(id, projection),
        this.carConfigService.findByUserId(id),
      ]);

      let ownCarData: PlayerCarData[] | undefined =
        findInvetory?.ownCars !== undefined
          ? findInvetory.ownCars.length < 1
            ? []
            : findInvetory.ownCars.map((car) => {
                const config = carConfigs.data.find(
                  (c) => c.assetId === car.assetId,
                );

                if (!config) {
                  throw new BadRequestException('Car config do not found!');
                }

                return {
                  assetId: config.assetId,
                  eqpDecals: config.eqpDecals,
                  eqpRims: config.eqpRims,
                  eqpCarSkins: config.eqpCarSkins,
                };
              })
          : undefined;

      const eqpCarData: PlayerCarData[] | undefined =
        findInvetory?.eqpCar && ownCarData
          ? ownCarData.filter(
              (config) => config.assetId === findInvetory?.eqpCar?.assetId,
            )
          : undefined;

      const ownCarSkinData: PlayerCarSkinData[] | undefined =
        findInvetory?.ownCarSkins !== undefined
          ? findInvetory.ownCarSkins.length < 1
            ? []
            : await Promise.all(
                findInvetory.ownCarSkins.map(async (skin) => {
                  let carAssetRefId = skin.assetMetaData?.carAssetRefId;

                  // Inventory may lack metaData after catalog migration; resolve from AssetData.
                  if (!carAssetRefId) {
                    const skinAsset =
                      await this.assetDataService.findByTypeAndId(
                        AssetType.CAR_SKIN,
                        skin.assetId,
                      );
                    carAssetRefId = skinAsset.metaData?.carAssetRefId;
                  }

                  if (!carAssetRefId) {
                    throw new BadRequestException(
                      `Car skin assetId=${skin.assetId} is missing metaData.carAssetRefId`,
                    );
                  }

                  const findAssetData =
                    await this.assetDataService.findByIdFullDoc(
                      String(carAssetRefId),
                    );

                  return {
                    carAssetId: findAssetData.assetId,
                    assetId: skin.assetId,
                  };
                }),
              )
          : undefined;

      let data: Partial<PlayerInvetoryByUser> = {
        equipped_avatarFrame: findInvetory?.eqpAvatarFrame?.assetId,
        owned_avatarFrame: findInvetory?.ownAvatarFrames?.map(
          (ast) => ast.assetId,
        ),
        equipped_character: findInvetory?.eqpCharacter?.assetId,
        owned_character: findInvetory?.ownCharacters?.map((ast) => ast.assetId),
        equipped_nameFrame: findInvetory?.eqpNameFrame?.assetId,
        owned_nameFrame: findInvetory?.ownNameFrames?.map((ast) => ast.assetId),
        equipped_title:
          findInvetory?.eqpTitle === undefined
            ? undefined
            : findInvetory?.eqpTitle === null
              ? null
              : {
                  [findInvetory?.eqpTitle?.assetId]:
                    this.localService.translate(
                      findInvetory?.eqpTitle?.assetName as LocalizedTextType,
                      userLang,
                    ),
                },
        owned_titles: findInvetory?.ownTitles?.map((ast) => ({
          [ast.assetId]: this.localService.translate(
            ast.assetName as LocalizedTextType,
            userLang,
          ),
        })),
        equipped_badges:
          findInvetory?.eqpBadges === undefined
            ? undefined
            : Object.fromEntries(
                Object.entries(findInvetory?.eqpBadges).map(
                  ([key, val]: [key: string, val: PlayerAsset | null]) => [
                    key,
                    val
                      ? {
                          [val.assetId]: this.localService.translate(
                            val.assetName as LocalizedTextType,
                            userLang,
                          ) as string,
                        }
                      : null,
                  ],
                ),
              ),
        owned_badges: findInvetory?.ownBadges?.map((ast) => ({
          [ast.assetId]: this.localService.translate(
            ast.assetName as LocalizedTextType,
            userLang,
          ) as string,
        })),
        equipped_car: eqpCarData ? eqpCarData[0] : undefined,
        owned_cars: ownCarData,
        ownDecals:
          findInvetory?.ownDecals.length > 0
            ? findInvetory?.ownDecals?.map((ast) => ast.assetId)
            : [],
        ownRims: findInvetory?.ownRims?.map((ast) => ast.assetId),
        ownCarSkins: ownCarSkinData,
      };

      // console.log('Data: ', data);

      data = removeUndefined(data);

      if (!projection) {
        //Store data in redis for 4 hr
        await this.redisService.set(
          `playerInventoryData:user:${id}:lang:${userLang}`,
          data,
        );
      }

      return {
        data,
      };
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

  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      const updatePlayerInventoryDto: UpdatePlayerInventoryDto = {};

      const findInvetory = await this.findByUserIdMongoDoc(user_id);

      await Promise.all(
        Object.entries(updateDto).map(
          ([key, val]: [key: string, val: number]) => {
            if (val === undefined) return;

            if (key === 'equipped_badges') {
              Object.entries(val).map(
                ([bkey, bval]: [bkey: string, bval: number]) => {
                  const findBadge = findInvetory.ownBadges.find(
                    (asset) => asset.assetId === bval,
                  );

                  if (!findBadge) {
                    throw new BadRequestException(
                      'User do not given own Badge!',
                    );
                  }
                  findInvetory.eqpBadges[bkey] = findBadge;
                },
              );

              updatePlayerInventoryDto.eqpBadges = findInvetory.eqpBadges;
            } else {
              const findAsset = findInvetory[OwnedAssetField[key]].find(
                (asset: PlayerAsset) => asset.assetId === val,
              );

              if (!findAsset) {
                throw new BadRequestException(`User do not own given ${key}!`);
              }

              updatePlayerInventoryDto[EquipAssetField[key]] = findAsset;
            }
          },
        ),
      );

      const updated = await this.playerInvetoryRepo.update(
        String(findInvetory._id),
        updatePlayerInventoryDto,
      );

      if (updated) {
        await this.writeThroughCanonicalInventory(updated);

        const friendFields = FRIEND_SNAPSHOT_EQUIP_FIELDS.filter(
          (field) => updateDto[field] !== undefined,
        );

        if (friendFields.length > 0) {
          void this.socketService
            .emitFriendProfileChanged(user_id, [...friendFields])
            .catch((error) =>
              console.log(
                'Failed to notify friends of equip change',
                error,
              ),
            );
        }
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

    let defaultInvPayload: UpdatePlayerInventoryDto = {
      ownAvatarFrames: [],
      ownCharacters: [],
      ownNameFrames: [],
      ownTitles: [],
      eqpBadges: {},
      ownBadges: [],
      ownCars: [],
      ownDecals: [],
      ownRims: [],
      ownCarSkins: [],
    };

    await Promise.all(
      defaultAssets.map(async (asset) => {
        const invOwnField = OwnAssetFieldName[asset.assetRefId.assetType];

        if (Object.hasOwn(OwnAssetFieldName, asset.assetRefId.assetType)) {
          const response: PlayerAssetDto = {
            assetId: asset.assetRefId.assetId,
            assetType: asset.assetRefId.assetType,
          };

          if (
            asset.assetRefId.assetType === AssetType.PLAYER_TITLE ||
            asset.assetRefId.assetType === AssetType.BADGE
          ) {
            response.assetName = asset.assetRefId.assetName;
          }

          if (
            asset.assetRefId.assetType === AssetType.CAR_SKIN &&
            asset.assetRefId.metaData &&
            Object.keys(asset.assetRefId.metaData).length
          ) {
            response.assetMetaData = asset.assetRefId.metaData;
          }

          defaultInvPayload[invOwnField].push(response);
        }
      }),
    );

    // console.log('defaultInvPayload: ', defaultInvPayload);

    await Promise.all([
      (defaultInvPayload.ownAvatarFrames =
        defaultInvPayload.ownAvatarFrames?.sort(
          (a, b) => a.assetId - b.assetId,
        )),
      (defaultInvPayload.ownCharacters = defaultInvPayload.ownCharacters?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      (defaultInvPayload.ownNameFrames = defaultInvPayload.ownNameFrames?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      (defaultInvPayload.ownTitles = defaultInvPayload.ownTitles?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      (defaultInvPayload.ownBadges = defaultInvPayload.ownBadges?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      ((defaultInvPayload.ownCars = defaultInvPayload.ownCars?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      (defaultInvPayload.ownDecals = defaultInvPayload.ownDecals?.sort(
        (a, b) => a.assetId - b.assetId,
      ))),
      ((defaultInvPayload.ownRims = defaultInvPayload.ownRims?.sort(
        (a, b) => a.assetId - b.assetId,
      )),
      (defaultInvPayload.ownCarSkins = defaultInvPayload.ownCarSkins?.sort(
        (a, b) => a.assetId - b.assetId,
      ))),
    ]);

    defaultInvPayload.eqpAvatarFrame = defaultInvPayload.ownAvatarFrames?.[0];
    defaultInvPayload.eqpCharacter = defaultInvPayload.ownCharacters?.[0];
    defaultInvPayload.eqpNameFrame = defaultInvPayload.ownNameFrames?.[0];
    defaultInvPayload.eqpCar = defaultInvPayload.ownCars?.[0];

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
              defaultInvPayload.ownCars.map((car) => {
                this.carConfigService.create({
                  userId,
                  assetId: car.assetId,
                });
              }),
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

    let i: number = 0;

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
