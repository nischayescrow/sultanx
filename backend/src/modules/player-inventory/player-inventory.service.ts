import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  EquippedBadgesDto,
  UpdatePlayerInventoryDto,
} from './dto/create-player-inventory.dto';
import Redis from 'ioredis';
import { PlayerInventoryRepository } from './repository/player-inventory.repository';
import { isObjectIdOrHexString, Types } from 'mongoose';
import {
  EquippedBadgesResType,
  EquippedBadgesType,
  PlayerAssetResType,
  PlayerAssets,
  PlayerEquipeInvetory,
  PlayerEquippedAssets,
  PlayerInventoryDocType,
  PlayerInventoryFullDoc,
  PlayerInvetoryByUser,
} from './types/player-inventory.type';
import { removeUndefined, toDotNotation } from '@/utils/helperFunctions';
import { UserService } from '../user/user.service';
import {
  EquippedBadges,
  OwnedAssetField,
  PlayerAsset,
  TrxnType,
} from './schema/player-inventory.schema';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { UpdatePlayerInvByUserDto } from './dto/update-player-inv-by-user.dto copy';
import { RewardService } from '../reward/reward.service';
import { RewardReason } from '../reward-transaction/schemas/reward-transaction.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { RedisService } from '../redis/redis.service';
import { LocalizationService } from '../localization/localization.service';
import { GameSettingService } from '../game-setting/game-setting.service';
import { LocalizedTextType } from '../localization/types/localized.type';

@Injectable()
export class PlayerInventoryService {
  constructor(
    private readonly playerInvetoryRepo: PlayerInventoryRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly rewardTrxnService: RewardTransactionService,
    private readonly rewardService: RewardService,
    @Inject(forwardRef(() => RedisService))
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    private readonly gameSettingService: GameSettingService,
  ) {}

  //helper functions
  async fetchAsset(asset: PlayerAsset): Promise<PlayerAssetResType> {
    // console.log('asset', asset);

    if (asset && asset.trxn_type === TrxnType.REWARD) {
      const findTrxn = await this.rewardTrxnService.findById(
        String(asset.trxn_id),
      );

      // console.log('findTrxn: ', findTrxn);

      return {
        trxn_id: findTrxn._id,
        trxn_type: TrxnType.REWARD,
        asset_no: findTrxn.image_no,
        asset_name: findTrxn.reward_name,
      };
    } else {
      return {
        trxn_id: new Types.ObjectId(''),
        trxn_type: TrxnType.PURCHASE,
        asset_no: 0,
        asset_name: {
          en: '',
          ar: '',
        },
      };
    }
  }

  async isUserOwnAsset(ownField: PlayerAsset[], trxn_id: string) {
    // console.log('ownField:', ownField, 'trxn_id: ', trxn_id);

    const isOwn = Array.from(ownField).findIndex(
      (ast) => String(ast.trxn_id) === trxn_id,
    );

    if (isOwn === -1)
      throw new UnauthorizedException('User do not own the Asset!!');

    return isOwn;
  }

  //CRUD apis
  async findById(id: string): Promise<{ data: PlayerInventoryDocType }> {
    try {
      if (!isObjectIdOrHexString(id)) {
        throw new BadRequestException('Invalid Inventory Id!');
      }

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerInventoryData:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerInventoryDocType = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findInvetory = await this.playerInvetoryRepo.findById(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Playor inventory do not found!');
      }

      const data: PlayerInventoryDocType = {
        id: String(findInvetory.id),
        user_id: String(findInvetory.user_id),
        equipped_avatarFrame: findInvetory.equipped_avatarFrame,
        owned_avatarFrame: findInvetory.owned_avatarFrame,
        equipped_character: findInvetory.equipped_character,
        owned_character: findInvetory.owned_character,
        equipped_nameFrame: findInvetory.equipped_nameFrame,
        owned_nameFrame: findInvetory.owned_nameFrame,
        equipped_title: findInvetory.equipped_title,
        owned_titles: findInvetory.owned_titles,
        equipped_badges: findInvetory.equipped_badges,
        owned_badges: findInvetory.owned_badges,
        createdAt: findInvetory.createdAt,
        updatedAt: findInvetory.updatedAt,
      };

      //Store data in redis for 4 hr
      await this.redisService.set(`playerInventoryData:${id}`, data);

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdFullDoc(id: string): Promise<PlayerInventoryFullDoc> {
    try {
      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerInventoryData:user:full:${id}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerInventoryFullDoc = JSON.parse(getDataFromRedis);

        return data;
      }

      const findInvetory: PlayerInventoryFullDoc | null =
        await this.playerInvetoryRepo.findByUserId(id);

      if (!findInvetory) {
        throw new NotFoundException('Player Inventory do not found!');
      }

      //Store data in redis for 4 hr
      await this.redisService.set(
        `playerInventoryData:user:full:${id}`,
        findInvetory,
      );

      return findInvetory;
    } catch (error) {
      console.log(error);
      throw error;
    }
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
        // console.log('From redis');
        const data: PlayerInvetoryByUser = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findInvetory = await this.playerInvetoryRepo.findByUserId(id);

      // console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Player Inventory do not found!');
      }

      let data: PlayerInvetoryByUser = {
        equipped_avatarFrame: null,
        owned_avatarFrame: [],
        equipped_character: null,
        owned_character: [],
        equipped_nameFrame: null,
        owned_nameFrame: [],
        equipped_title: null,
        owned_titles: [],
        equipped_badges: null,
        owned_badges: [],
      };

      const playerAssets: PlayerAssets = {
        equipped_avatarFrame: findInvetory.equipped_avatarFrame,
        owned_avatarFrame: findInvetory.owned_avatarFrame,
        equipped_character: findInvetory.equipped_character,
        owned_character: findInvetory.owned_character,
        equipped_nameFrame: findInvetory.equipped_nameFrame,
        owned_nameFrame: findInvetory.owned_nameFrame,
        equipped_title: findInvetory.equipped_title,
        owned_titles: findInvetory.owned_titles,
        equipped_badges: findInvetory.equipped_badges,
        owned_badges: findInvetory.owned_badges,
      };

      await Promise.all(
        Object.keys(playerAssets).map(async (aKey) => {
          if (playerAssets[aKey] === null) return;

          if (Array.isArray(playerAssets[aKey])) {
            data[aKey] = await Promise.all(
              playerAssets[aKey].map(async (ast) => {
                const findAsset = await this.fetchAsset(ast);
                if (aKey === 'owned_titles' || aKey === 'owned_badges') {
                  return {
                    [findAsset.asset_no]: await this.localService.translate(
                      findAsset.asset_name,
                      userLang,
                    ),
                  };
                }

                return findAsset.asset_no;
              }),
            );
          } else if (aKey === 'equipped_badges') {
            if (playerAssets.equipped_badges) {
              const equippedBadges: EquippedBadgesResType = {};

              const cleanObject = (
                playerAssets.equipped_badges as any
              ).toObject();

              Object.entries(cleanObject).map(async ([key, val]) => {
                if (val === null) {
                  equippedBadges[key] = null;
                  return;
                }

                const findAsset = await this.fetchAsset(val as PlayerAsset);

                equippedBadges[key] = {
                  [findAsset.asset_no]: await this.localService.translate(
                    findAsset.asset_name,
                    userLang,
                  ),
                };
              });

              data[aKey] = equippedBadges;
            }
          } else {
            const findAsset = await this.fetchAsset(playerAssets[aKey]);

            if (aKey === 'equipped_title') {
              data[aKey] = {
                [findAsset.asset_no]: await this.localService.translate(
                  findAsset.asset_name,
                  userLang,
                ),
              };
            } else {
              data[aKey] = findAsset.asset_no;
            }
          }
        }),
      );

      console.log('data: ', data);

      //Store data in redis for 4 hr
      await this.redisService.set(
        `playerInventoryData:user:${id}:lang:${userLang}`,
        data,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserIdEquipe(
    id: string,
    lang?: Language,
  ): Promise<{ data: PlayerEquipeInvetory }> {
    try {
      const userLang =
        lang !== undefined
          ? lang
          : await this.gameSettingService.getUserLang(id);

      //Get data from redis if exist
      const getDataFromRedis = await this.redisService.get(
        `playerInventoryData:equipped:user:${id}:lang:${userLang}`,
      );

      if (getDataFromRedis) {
        // console.log('From redis');
        const data: PlayerInvetoryByUser = JSON.parse(getDataFromRedis);

        return {
          data,
        };
      }

      const findInvetory = await this.playerInvetoryRepo.findByUserId(id);

      console.log('findById', findInvetory);

      if (!findInvetory) {
        throw new NotFoundException('Player Inventory do not found!');
      }

      let data: PlayerEquipeInvetory = {
        equipped_avatarFrame: null,
        equipped_character: null,
        equipped_nameFrame: null,
        equipped_title: null,
        equipped_badges: null,
      };

      const playerAssets: PlayerEquippedAssets = {
        equipped_avatarFrame: findInvetory.equipped_avatarFrame,
        equipped_character: findInvetory.equipped_character,
        equipped_nameFrame: findInvetory.equipped_nameFrame,
        equipped_title: findInvetory.equipped_title,
        equipped_badges: findInvetory.equipped_badges,
      };

      await Promise.all(
        Object.keys(playerAssets).map(async (aKey) => {
          if (playerAssets[aKey] === null) return;

          if (Array.isArray(playerAssets[aKey])) {
            data[aKey] = await Promise.all(
              playerAssets[aKey].map(async (ast) => {
                const findAsset = await this.fetchAsset(ast);
                if (aKey === 'owned_titles' || aKey === 'owned_badges') {
                  return {
                    [findAsset.asset_no]: await this.localService.translate(
                      findAsset.asset_name,
                      userLang,
                    ),
                  };
                }

                return findAsset.asset_no;
              }),
            );
          } else if (aKey === 'equipped_badges') {
            if (playerAssets.equipped_badges) {
              const equippedBadges: EquippedBadgesResType = {};

              const cleanObject = (
                playerAssets.equipped_badges as any
              ).toObject();

              Object.entries(cleanObject).map(async ([key, val]) => {
                if (val === null) {
                  equippedBadges[key] = null;
                  return;
                }

                const findAsset = await this.fetchAsset(val as PlayerAsset);

                equippedBadges[key] = {
                  [findAsset.asset_no]: await this.localService.translate(
                    findAsset.asset_name,
                    userLang,
                  ),
                };
              });

              data[aKey] = equippedBadges;
            }
          } else {
            const findAsset = await this.fetchAsset(playerAssets[aKey]);

            if (aKey === 'equipped_title') {
              data[aKey] = {
                [findAsset.asset_no]: await this.localService.translate(
                  findAsset.asset_name,
                  userLang,
                ),
              };
            } else {
              data[aKey] = findAsset.asset_no;
            }
          }
        }),
      );

      //Store data in redis for 4 hr
      await this.redisService.set(
        `playerInventoryData:equipped:user:${id}:lang:${userLang}`,
        data,
      );

      return {
        data,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async isUserOwnAssetNo(
    user_id: string,
    ownField: string,
    num: number,
  ): Promise<PlayerAsset | null> {
    if (num === null) return null;

    let userAsset: PlayerAsset | null = null;
    // console.log('isUserOwnAssetNo: ', user_id, ownField, num);

    const findInvetory = await this.findByUserIdFullDoc(user_id);

    const ownArr = findInvetory[ownField] as PlayerAsset[];

    if (!ownArr || ownArr.length < 1) {
      throw new UnauthorizedException('User do not own the Asset!!');
    }

    await Promise.all(
      ownArr.map(async (ast) => {
        const findAsset = await this.fetchAsset(ast);
        if (findAsset.asset_no === num)
          userAsset = {
            trxn_id: findAsset.trxn_id,
            trxn_type: findAsset.trxn_type,
          };
      }),
    );

    if (!userAsset)
      throw new UnauthorizedException('User do not own the Asset!!');

    return userAsset;
  }

  async updateById(
    id: string,
    updatePlayerInventoryDto: UpdatePlayerInventoryDto,
  ) {
    // console.log('updatePlayerInventoryDto: ', updatePlayerInventoryDto);

    try {
      const findInvetory = await this.findById(id);

      if (
        updatePlayerInventoryDto.user_id &&
        findInvetory.data.user_id !== updatePlayerInventoryDto.user_id
      ) {
        const findInvetory = await this.findByUserId(
          updatePlayerInventoryDto.user_id,
        );

        if (findInvetory && findInvetory.data) {
          throw new BadRequestException('Player inventory already exist!');
        }
      }

      updatePlayerInventoryDto = removeUndefined(updatePlayerInventoryDto);

      // console.log('updatePlayerInventoryDto-after: ', updatePlayerInventoryDto);

      //Verify given trxn_ids
      await Promise.all(
        Object.keys(updatePlayerInventoryDto).map(async (uKey) => {
          if (Array.isArray(updatePlayerInventoryDto[uKey])) {
            //Verify owned assets
            await Promise.all(
              updatePlayerInventoryDto[uKey].map(async (k) => {
                return await this.fetchAsset(k);
              }),
            );
          } else {
            await this.fetchAsset(updatePlayerInventoryDto[uKey]);
          }
        }),
      );

      //check weather equipped assets owned by user or not
      Object.keys(OwnedAssetField).map(async (key) => {
        if (Object.hasOwn(updatePlayerInventoryDto, key)) {
          const getOwnField: string = OwnedAssetField[key];

          if (Array.isArray(updatePlayerInventoryDto[key])) {
            (updatePlayerInventoryDto[key] as PlayerAsset[]).map(
              async (ast) => {
                await this.isUserOwnAsset(
                  Object.hasOwn(updatePlayerInventoryDto, getOwnField)
                    ? updatePlayerInventoryDto[getOwnField]
                    : (findInvetory.data[getOwnField] as PlayerAsset[]),
                  String(ast.trxn_id),
                );
              },
            );
          } else {
            await this.isUserOwnAsset(
              Object.hasOwn(updatePlayerInventoryDto, getOwnField)
                ? updatePlayerInventoryDto[getOwnField]
                : (findInvetory.data[getOwnField] as PlayerAsset[]),
              String((updatePlayerInventoryDto[key] as PlayerAsset).trxn_id),
            );
          }
        }
      });

      await this.playerInvetoryRepo.update(id, updatePlayerInventoryDto);

      //clear data in redis
      await this.redisService.del(`playerInventoryData:${id}`);
      await this.redisService.del(
        `playerInventoryData:user:full:${findInvetory.data.user_id}`,
      );
      await this.redisService.delPattern(`playerInventoryData:user:${id}:*`);
      await this.redisService.delPattern(
        `playerInventoryData:equipped:user:${id}:lang:*`,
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

      if (Object.keys(updateDto).length < 1) {
        return {
          message: 'Inventory updated successfully',
        };
      }

      // console.log('updateDto: ', updateDto);

      const findInvetory = await this.findByUserIdFullDoc(user_id);

      updateDto = removeUndefined(updateDto);

      await Promise.all(
        Object.keys(updateDto).map(async (uKey) => {
          const getOwnField: string = OwnedAssetField[uKey];

          if (
            uKey === 'equipped_badges' &&
            updateDto.equipped_badges &&
            Object.keys(updateDto.equipped_badges).length > 0
          ) {
            const equippedBadges: EquippedBadgesDto = {
              1: null,
              2: null,
              3: null,
            };

            await Promise.all(
              Object.keys(updateDto.equipped_badges).map(async (k) => {
                if (
                  updateDto.equipped_badges?.[k] === null ||
                  updateDto.equipped_badges?.[k] === undefined
                ) {
                  equippedBadges[k] = null;
                } else {
                  const ast: PlayerAsset | null = await this.isUserOwnAssetNo(
                    user_id,
                    getOwnField,
                    updateDto.equipped_badges?.[k],
                  );

                  equippedBadges[k] = ast;
                }
              }),
            );

            updatePlayerInventoryDto.equipped_badges = equippedBadges;
          } else {
            updatePlayerInventoryDto[uKey] = await this.isUserOwnAssetNo(
              user_id,
              getOwnField,
              updateDto[uKey],
            );
          }
        }),
      );

      await this.playerInvetoryRepo.update(
        String(findInvetory._id),
        updatePlayerInventoryDto,
      );

      //clear data in redis
      await this.redisService.del(
        `playerInventoryData:${String(findInvetory._id)}`,
      );
      await this.redisService.del(`playerInventoryData:user:full:${user_id}`);
      await this.redisService.delPattern(
        `playerInventoryData:user:${user_id}:*`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:equipped:user:${user_id}:lang:*`,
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
      const findInvetory = await this.findById(id);

      await this.playerInvetoryRepo.delete(id);

      //clear data in redis
      await this.redisService.del(
        `playerInventoryData:${findInvetory.data.id}`,
      );
      await this.redisService.del(
        `playerInventoryData:user:full:${findInvetory.data.user_id}`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:user:${findInvetory.data.user_id}:*`,
      );
      await this.redisService.delPattern(
        `playerInventoryData:equipped:user:${findInvetory.data.user_id}:lang:*`,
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
      const findInvetory = await this.playerInvetoryRepo.findByUserId(user_id);

      if (!findInvetory) {
        return;
      }

      await this.deleteById(findInvetory.id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(user_id: string) {
    // console.log('CreatePlayerInventoryDto: ', CreatePlayerInventoryDto);

    let findInvetory: PlayerInventoryFullDoc;

    try {
      try {
        findInvetory = await this.findByUserIdFullDoc(user_id);

        if (findInvetory) {
          throw new BadRequestException('Player already have inventory!');
        }
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          throw error;
        }
      }

      const createdInventory = await this.playerInvetoryRepo.create({
        user_id,
      });

      // assign default asset to user as reward
      const DEFAULT_ASSETS: string[] = process.env.DEFAULT_INVENTORY_ASSETS!
        ? process.env.DEFAULT_INVENTORY_ASSETS!.split(',')
        : [];

      // console.log("DEFAULT_ASSETS: ", DEFAULT_ASSETS);

      if (DEFAULT_ASSETS.length >= 1) {
        for (let asset of DEFAULT_ASSETS) {
          // console.log("asset: ", asset);

          const findReward =
            await this.rewardService.getRewardAndItemFullDoc(asset);

          // console.log("findReward: ", findReward)

          await this.rewardTrxnService.create({
            user_id,
            reward_date: new Date(Date.now()),
            reward_name: findReward.item?.name as LocalizedTextType,
            reward_type: findReward.reward.reward_type,
            reward_reason: RewardReason.DEFAULT_ASSESTS,
            item_type: findReward.item?.type,
            image_no: findReward.reward.image_no,
            reward_description: findReward.item?.description,
            item_rarity: findReward.item?.rarity,
            quantity: findReward.reward.quantity,
            isConsumable: findReward.reward.isConsumable,
            isTradable: findReward.reward.isTradable,
            expiresAt: findReward.reward.expiresAt,
          });
        }
      }

      findInvetory = await this.findByUserIdFullDoc(user_id);

      // console.log('findInvetory: ', findInvetory);

      const playload = {
        equipped_avatarFrame: {
          trxn_id: String(findInvetory.owned_avatarFrame[0].trxn_id),
          trxn_type: findInvetory.owned_avatarFrame[0].trxn_type,
        },
        equipped_character: {
          trxn_id: String(findInvetory.owned_character[0].trxn_id),
          trxn_type: findInvetory.owned_character[0].trxn_type,
        },
        equipped_nameFrame: {
          trxn_id: String(findInvetory.owned_nameFrame[0].trxn_id),
          trxn_type: findInvetory.owned_nameFrame[0].trxn_type,
        },
      };

      //Equipe default assetes
      await this.updateById(createdInventory.id, playload);

      console.log('playload: ', playload);

      return createdInventory;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async seed() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.create(usr.id);
      }),
    );

    return { ok: true };
  }

  async seedEquippedItems() {
    const findUsers = await this.userService.findAll();

    if (!findUsers || !findUsers.data) {
      return;
    }

    let i: number = 0;

    await Promise.all(
      findUsers.data.map(async (usr) => {
        await this.updateByUserId(usr.id, {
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
