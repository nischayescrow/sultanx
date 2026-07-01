import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { UpdatePlayerInventoryDto } from './dto/create-player-inventory.dto';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { Types } from 'mongoose';
import {
  PlayerInventoryDocType,
  PlayerInvetoryByUser,
} from './types/player-inventory.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import {
  EquippedBadges,
  OwnedAssetField,
  PlayerAsset,
  PlayerInventory,
} from './schema/player-inventory.schema';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto copy';
import { GameDataService } from '../gameData/gameData.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import {
  LocalizationService,
  localizeFields,
} from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { CreateGameDataTrxnDto } from '../game-data-transaction/dto/game-data-transaction.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { CarConfigService } from '../car-config/car-config.service';

@Injectable()
export class PlayerInventoryService {
  constructor(
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    @Inject(forwardRef(() => GameDataTrxnService))
    private readonly gameDataTrxnService: GameDataTrxnService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => GameSettingService))
    private readonly gameSettingService: GameSettingService,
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

      // let data: Partial<PlayerInventoryDocType> = {
      //   eqpAvatarFrame: findInvetory.eqpAvatarFrame
      //     ? {
      //         assetType: findInvetory.eqpAvatarFrame.assetType,
      //         assetId: findInvetory.eqpAvatarFrame.assetId,
      //       }
      //     : findInvetory.eqpAvatarFrame === null
      //       ? null
      //       : undefined,
      //   ownAvatarFrames: findInvetory.ownAvatarFrames
      //     ? findInvetory.ownAvatarFrames.map((ast) => ({
      //         assetType: ast.assetType,
      //         assetId: ast.assetId,
      //       }))
      //     : undefined,
      //   eqpCharacter: findInvetory.eqpCharacter
      //     ? {
      //         assetType: findInvetory.eqpCharacter.assetType,
      //         assetId: findInvetory.eqpCharacter.assetId,
      //       }
      //     : findInvetory.eqpCharacter === null
      //       ? null
      //       : undefined,
      //   ownCharacters: findInvetory.ownCharacters
      //     ? findInvetory.ownCharacters.map((ast) => ({
      //         assetType: ast.assetType,
      //         assetId: ast.assetId,
      //       }))
      //     : undefined,
      //   eqpNameFrame: findInvetory.eqpNameFrame
      //     ? {
      //         ...findInvetory.eqpNameFrame,
      //         assetName: this.localService.translate(
      //           findInvetory.eqpNameFrame.assetName,
      //           userLang,
      //         ),
      //       }
      //     : findInvetory.eqpNameFrame === null
      //       ? null
      //       : undefined,
      //   ownNameFrames: findInvetory.ownNameFrames
      //     ? findInvetory.ownNameFrames.map((ast) => ({
      //         ...ast,
      //         assetName: this.localService.translate(ast.assetName, userLang),
      //       }))
      //     : undefined,
      //   eqpTitle: findInvetory.eqpTitle
      //     ? {
      //         ...findInvetory.eqpTitle,
      //         assetName: this.localService.translate(
      //           findInvetory.eqpTitle.assetName,
      //           userLang,
      //         ),
      //       }
      //     : findInvetory.eqpTitle === null
      //       ? null
      //       : undefined,
      //   ownTitles: findInvetory.ownTitles
      //     ? findInvetory.ownTitles.map((ast) => ({
      //         ...ast,
      //         assetName: this.localService.translate(ast.assetName, userLang),
      //       }))
      //     : undefined,
      //   eqpBadges: findInvetory?.eqpBadges
      //     ? Object.fromEntries(
      //         Object.entries(findInvetory.eqpBadges).map(
      //           ([key, val]: [key: string, val: PlayerAsset]) => [
      //             key,
      //             val
      //               ? {
      //                   ...val,
      //                   assetName: this.localService.translate(
      //                     val.assetName,
      //                     userLang,
      //                   ),
      //                 }
      //               : null,
      //           ],
      //         ),
      //       )
      //     : undefined,
      //   ownBadges: findInvetory.ownBadges
      //     ? findInvetory.ownBadges.map((ast) => ({
      //         ...ast,
      //         assetName: this.localService.translate(ast.assetName, userLang),
      //       }))
      //     : undefined,
      //   eqpCar: findInvetory.eqpCar
      //     ? {
      //         ...findInvetory.eqpCar,
      //         assetName: this.localService.translate(
      //           findInvetory.eqpCar.assetName,
      //           userLang,
      //         ),
      //       }
      //     : findInvetory.eqpCar === null
      //       ? null
      //       : undefined,
      //   ownCars: findInvetory.ownCars
      //     ? findInvetory.ownCars.map((ast) => ({
      //         ...ast,
      //         assetName: this.localService.translate(ast.assetName, userLang),
      //       }))
      //     : undefined,
      // };

      let data: Partial<PlayerInventoryDocType> = {};

      let { _id, userId, createdAt, updatedAt, ...rest } = findInvetory;

      Object.entries(rest).map(([key, val]) => {
        if (val === undefined) data[key] = undefined;
        if (val === null) data[key] = null;

        if (Array.isArray(val)) {
          data[key] = val.map((ast) => ({
            assetType: ast.assetType,
            assetId: ast.assetId,
            assetName: this.localService.translate(ast.assetName, userLang),
          }));
        } else if (val instanceof PlayerAsset) {
          data[key] = {
            assetType: val.assetType,
            assetId: val.assetId,
            assetName: this.localService.translate(val.assetName, userLang),
          };
        } else if (val instanceof EquippedBadges) {
          data[key] = {
            1: {
              assetType: val[1].assetType,
              assetId: val[1].assetId,
              assetName: this.localService.translate(
                val[1].assetName,
                userLang,
              ),
            },
            2: {
              assetType: val[2].assetType,
              assetId: val[2].assetId,
              assetName: this.localService.translate(
                val[2].assetName,
                userLang,
              ),
            },
            3: {
              assetType: val[3].assetType,
              assetId: val[3].assetId,
              assetName: this.localService.translate(
                val[3].assetName,
                userLang,
              ),
            },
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

      const eqpCarData = findInvetory?.eqpCar
        ? carConfigs.data.filter(
            (config) => config.assetId === findInvetory?.eqpCar?.assetId,
          )
        : undefined;

      const ownCarData =
        findInvetory?.ownCars !== undefined
          ? findInvetory.ownCars.length < 1
            ? []
            : findInvetory.ownCars?.map((car) => {
                const findConfig = carConfigs.data.filter(
                  (config) => config.assetId === car.assetId,
                );

                return {
                  assetId: findConfig[0].assetId,
                  eqpDecals:
                    findConfig[0].eqpDecals.length > 1
                      ? findConfig[0].eqpDecals.map((dcl) => dcl.assetId)
                      : [],
                  eqpRims: findConfig[0].eqpRims
                    ? findConfig[0].eqpRims.assetId
                    : 0,
                };
              })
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
                      findInvetory?.eqpTitle?.assetName,
                      userLang,
                    ) ?? 'NULL',
                },
        owned_titles: findInvetory?.ownTitles?.map((ast) => ({
          [ast.assetId]:
            this.localService.translate(ast.assetName, userLang) ?? 'NULL',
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
                            val.assetName,
                            userLang,
                          ) as string,
                        }
                      : null,
                  ],
                ),
              ),
        owned_badges: findInvetory?.ownBadges?.map((ast) => ({
          [ast.assetId]: this.localService.translate(
            ast.assetName,
            userLang,
          ) as string,
        })),
        equipped_car: eqpCarData
          ? {
              assetId: eqpCarData[0].assetId,
              eqpDecals:
                eqpCarData[0].eqpDecals.length > 1
                  ? eqpCarData[0].eqpDecals.map((dcl) => dcl.assetId)
                  : [],
              eqpRims: eqpCarData[0].eqpRims
                ? eqpCarData[0].eqpRims.assetId
                : 0,
            }
          : eqpCarData,
        owned_cars: ownCarData,
      };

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
  ) {
    try {
      updatePlayerInventoryDto = removeUndefined(updatePlayerInventoryDto);

      const findInvetory = await this.findById(id);

      if (
        updatePlayerInventoryDto.userId &&
        String(findInvetory.userId) !== updatePlayerInventoryDto.userId
      ) {
        const findInvetory = await this.findByUserId(
          updatePlayerInventoryDto.userId,
        );

        if (findInvetory && findInvetory.data) {
          throw new BadRequestException('Player inventory already exist!');
        }
      }

      await this.playerInvetoryRepo.update(id, updatePlayerInventoryDto);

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

      return {
        message: 'Inventory updated successfully',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateByUserId(user_id: string, updateDto: UpdatePlayerInvByUserDto) {
    try {
      const updatePlayerInventoryDto: UpdatePlayerInventoryDto = {};

      updateDto = removeUndefined(updateDto);

      // console.log('updateDto: ', updateDto);

      const findInvetory = await this.playerInvetoryRepo.findByUserId(user_id);

     

      await this.playerInvetoryRepo.update(
        String(findInvetory._id),
        updatePlayerInventoryDto,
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
        `playerInventoryData:user:full:${findInvetory.userId}`,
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

  async create(userId: string) {
    // console.log('CreatePlayerInventoryDto: ', CreatePlayerInventoryDto);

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

      // assign default asset to user as reward
      const DEFAULT_ASSETS: string[] = process.env.DEFAULT_INVENTORY_ASSETS!
        ? process.env.DEFAULT_INVENTORY_ASSETS!.split(',')
        : [];

      // console.log("DEFAULT_ASSETS: ", DEFAULT_ASSETS);

      if (DEFAULT_ASSETS.length >= 1) {
        for (let asset of DEFAULT_ASSETS) {
          // console.log("asset: ", asset);

          const findData =
            await this.gameDataService.getGameAndAssetFullDoc(asset);

          // console.log("findReward: ", findReward)

          let trxnPayload: CreateGameDataTrxnDto = {
            userId,
            source: GameDataSource.DEFAULT_SYSTEM,
            assetName: findData.assetData.assetName,
            assetType: findData.assetData.assetType,
            assetId: findData.assetData.assetId,
            assetDescription:
              findData.assetData.description !== null
                ? findData.assetData.description
                : undefined,
            quantity: findData.gameData.quantity,
            transactionType: GameDataTrxnType.CREDIT,
            isConsumable: findData.gameData.isConsumable,
            isTradable: findData.gameData.isTradable,
            expiresAt: findData.gameData.expiresAt,
          };

          if (findData.assetData.currencyType !== undefined) {
            trxnPayload.currencyType = findData.assetData.currencyType;
          }

          if (findData.assetData.rarity !== undefined) {
            trxnPayload.rarity = findData.assetData.rarity;
          }

          await this.gameDataTrxnService.create(trxnPayload);
        }
      }

      const updatedInv = await this.findByUserIdMongoDoc(userId);

      // console.log('findInvetory: ', findInvetory);

      const playload: UpdatePlayerInventoryDto = {
        eqpAvatarFrame: updatedInv?.ownAvatarFrames?.[0],
        eqpCharacter: updatedInv?.ownCharacters?.[0],
        eqpNameFrame: updatedInv?.ownNameFrames?.[0],
        eqpCar: updatedInv?.ownCars?.[0],
      };

      //Equipe default assetes
      await this.updateById(createdInventory.id, playload);

      // console.log('playload: ', playload);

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
