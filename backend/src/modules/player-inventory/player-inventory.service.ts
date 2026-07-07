import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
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
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { CreateGameDataTrxnDto } from '../game-data-transaction/dto/game-data-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfigService } from '../car-config/car-config.service';
import { LocalizedTextType } from '../localization/types/localized.type';
import { AssetDataService } from '../assetData/assetData.service';
import { AssetType } from '../assetData/schemas/assetData.schema';
import { Types } from 'mongoose';

@Injectable()
export class PlayerInventoryService {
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
  ) {}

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
          data[key] = val.map((ast) =>
            this.getLocalizedAssetInfo(ast, userLang),
          );
        } else if (val instanceof PlayerAsset) {
          data[key] = this.getLocalizedAssetInfo(val, userLang);
        } else if (val instanceof EquippedBadges) {
          data[key] = {
            1: this.getLocalizedAssetInfo(val[1], userLang),
            2: this.getLocalizedAssetInfo(val[2], userLang),
            3: this.getLocalizedAssetInfo(val[3], userLang),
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

      const findInvetory = await this.playerInvetoryRepo.findByUserId(
        id,
        projection,
      );

      const carConfigs = await this.carConfigService.findByUserId(id);

      const ownCarData: PlayerCarData[] | undefined =
        findInvetory?.ownCars !== undefined
          ? findInvetory.ownCars.length < 1
            ? []
            : carConfigs.data.map((config) => ({
                assetId: config.assetId,
                eqpDecals: config.eqpDecals,
                eqpRims: config.eqpRims,
                eqpCarSkins: config.eqpCarSkins,
              }))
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
                  const findAssetData =
                    await this.assetDataService.findByIdFullDoc(
                      String(
                        skin.assetMetaData?.carAssetRefId as Types.ObjectId,
                      ),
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
        const findInvetory = await this.findByUserIdMongoDoc(
          updatePlayerInventoryDto.userId,
        );

        if (findInvetory && String(findInvetory._id) !== id) {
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

      //clear data in redis
      await this.redisService.del(`playerInventoryData:${id}`);
      await this.redisService.del(
        `playerInventoryData:user:mongo:${findInvetory.userId}`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:full:${findInvetory.userId}:*`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:${findInvetory.userId}:*`,
      );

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

      await this.playerInvetoryRepo.update(
        String(findInvetory._id),
        updatePlayerInventoryDto,
      );

      //clear data in redis
      await this.redisService.del(`playerInventoryData:${findInvetory._id}`);
      await this.redisService.del(
        `playerInventoryData:user:mongo:${findInvetory.userId}`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:full:${findInvetory.userId}:*`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:${findInvetory.userId}:*`,
      );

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

      //clear data in redis
      await this.redisService.del(`playerInventoryData:${findInvetory._id}`);
      await this.redisService.del(
        `playerInventoryData:user:mongo:${findInvetory.userId}`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:full:${findInvetory.userId}:*`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:${findInvetory.userId}:*`,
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
      const findInvetory = await this.playerInvetoryRepo.findByUserId(user_id, {
        _id: 1,
      });

      if (!findInvetory) {
        return { status: true };
      }

      await this.deleteById(String(findInvetory._id));

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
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
      const createdInventory = await this.playerInvetoryRepo.create({
        userId,
      });

      // assign default assets to user
      const DEFAULT_ASSETS: string[] = process.env.DEFAULT_INVENTORY_ASSETS!
        ? process.env.DEFAULT_INVENTORY_ASSETS!.split(',')
        : [];

      const defaultInvPayload: UpdatePlayerInventoryDto = {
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

      if (DEFAULT_ASSETS.length > 0) {
        //put asset into player inventory:
        await Promise.all(
          DEFAULT_ASSETS.map(async (asset) => {
            const findData =
              await this.gameDataService.getGameAndAssetFullDoc(asset);

            const invOwnField = OwnAssetFieldName[findData.assetData.assetType];
            if (
              Object.hasOwn(OwnAssetFieldName, findData.assetData.assetType)
            ) {
              const response: PlayerAssetDto = {
                assetId: findData.assetData.assetId,
                assetType: findData.assetData.assetType,
              };

              if (
                findData.assetData.assetType === AssetType.PLAYER_TITLE ||
                findData.assetData.assetType === AssetType.BADGE
              ) {
                response.assetName = findData.assetData.assetName;
              }

              if (
                findData.assetData.assetType === AssetType.CAR_SKIN &&
                Object.keys(findData.gameData.metaData).length
              ) {
                response.assetMetaData = findData.gameData.metaData;
              }

              defaultInvPayload[invOwnField].push(response);

              if (findData.assetData.assetType === AssetType.CAR_MODEL) {
                await this.carConfigService.create({
                  userId,
                  assetId: findData.assetData.assetId,
                });
              }
            }
          }),
        );

        //==================> Create Game data Trxn. <==================
        // let trxnPayload: CreateGameDataTrxnDto = {
        //   userId,
        //   source: GameDataSource.DEFAULT_SYSTEM,
        //   assetName: findData.assetData.assetName,
        //   assetType: findData.assetData.assetType,
        //   assetId: findData.assetData.assetId,
        //   assetDescription:
        //     findData.assetData.description !== null
        //       ? findData.assetData.description
        //       : undefined,
        //   quantity: findData.gameData.quantity,
        //   transactionType: GameDataTrxnType.CREDIT,
        //   isConsumable: findData.gameData.isConsumable,
        //   isTradable: findData.gameData.isTradable,
        //   expiresAt: findData.gameData.expiresAt,
        // };

        // if (findData.assetData.currencyType !== undefined) {
        //   trxnPayload.currencyType = findData.assetData.currencyType;
        // }

        // if (findData.assetData.rarity !== undefined) {
        //   trxnPayload.rarity = findData.assetData.rarity;
        // }

        // await this.gameDataTrxnService.create(trxnPayload);
      }

      defaultInvPayload.eqpAvatarFrame = defaultInvPayload.ownAvatarFrames?.[0];
      defaultInvPayload.eqpCharacter = defaultInvPayload.ownCharacters?.[0];
      defaultInvPayload.eqpNameFrame = defaultInvPayload.ownNameFrames?.[0];
      defaultInvPayload.eqpCar = defaultInvPayload.ownCars?.[0];

      // console.log('defaultInvPayload: ', defaultInvPayload);

      const updated = await this.updateById(
        createdInventory.id,
        defaultInvPayload,
      );

      return updated;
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

    await Promise.all(
      findUsers.map(async (usr) => {
        await this.create(String(usr._id));
      }),
    );

    return { ok: true };
  }

  async seedEquippedItems() {
    const findUsers = await this.userService.findAll({ _id: 1 });

    if (!findUsers) {
      return;
    }

    let i: number = 0;

    await Promise.all(
      findUsers.map(async (usr) => {
        await this.updateByUserId(String(usr._id), {
          equipped_avatarFrame: Math.floor(Math.random() * 10),
          equipped_character: Math.floor(Math.random() * 5),
          equipped_nameFrame: Math.floor(Math.random() * 10),
          equipped_title: Math.floor(Math.random() * 20),
          equipped_badges: {
            '1': Math.floor(Math.random() * 20),
            '2': Math.floor(Math.random() * 20),
            '3': Math.floor(Math.random() * 20),
          },
        });
      }),
    );

    return { ok: true };
  }
}
