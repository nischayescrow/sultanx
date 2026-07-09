import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';
import {
  LevelProgressDoc,
  LevelProgressPopUp,
} from './types/level-progress.type';
import { UserService } from '../user/user.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { GameDataService } from '../gameData/gameData.service';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { CreateGameDataTrxnDto } from '../game-data-transaction/dto/game-data-transaction.dto';
import { GameDataSource } from '../gameData/schemas/gameData.schema';
import { GameDataTrxnType } from '../game-data-transaction/schemas/game-data-transaction.schema';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { LevelProgress } from './schemas/level-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class LevelProgressService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly levelProgressRepo: LevelProgressRepository,
    private readonly pLevelService: PlayerlevelService,
    private readonly gameDataService: GameDataService,
    private readonly gameDataTrxnService: GameDataTrxnService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>> {
    try {
      const findDoc = await this.levelProgressRepo.findById(id, projection);

      return findDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<LevelProgress>[]> {
    try {
      const findDocs = await this.levelProgressRepo.findByUserId(
        userId,
        projection,
      );
      return findDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserLevelPopUp(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: Partial<LevelProgressPopUp> | [] }> {
    try {
      const findDoc = await this.levelProgressRepo.getUserLevelPopup(
        userId,
        removeUndefined({
          currentLevel:
            projection && Object.hasOwn(projection, 'current_level')
              ? projection.current_level
              : undefined,
        }),
      );

      if (!findDoc) {
        return { data: [] };
      }

      const findData = await this.gameDataTrxnService.findById(
        String(findDoc.gameDataTrnxId),
      );

      const data: Partial<LevelProgressPopUp> = {
        current_level: findDoc.currentLevel,
        assetType: findData.assetType,
        assetId: findData.assetId,
        amt_text: `+${findData.quantity}`,
      };

      return { data: removeUndefined<Partial<LevelProgressPopUp>>(data) };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLevelProgressDto: CreateLevelProgressDto) {
    try {
      const created = await this.levelProgressRepo.create(
        createLevelProgressDto,
      );

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateLevelProgressDto: UpdateLevelProgressDto) {
    try {
      const updated = await this.levelProgressRepo.update(
        id,
        updateLevelProgressDto,
      );

      return updated;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      const deleted = await this.levelProgressRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const docs = await this.levelProgressRepo.findByUserId(user_id, {
        _id: 1,
      });

      if (!docs || docs.length < 1) {
        return { status: true };
      }

      await Promise.all(
        docs.map(async (doc) => {
          await this.deleteById(String(doc._id));
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updatePlayerLevel(userId: string) {
    const findUser = await this.userService.findByIdFullDoc(userId);
    const BASE_XP = parseFloat(process.env.LEVEL_BASE_XP!);
    const MULTIPLIER = parseFloat(process.env.LEVEL_MUTIPLIER!);

    if (
      findUser.totalXp === undefined ||
      findUser.levelTarget === undefined ||
      findUser.totalXp < findUser.levelTarget
    ) {
      return;
    }

    const findPlayerLevel = await this.pLevelService.findByLevelNo(
      findUser.level,
      Language.ENGLISH,
    );

    // console.log('findPlayerLevel: ', findPlayerLevel);

    const getData = await this.gameDataService.getGameAndAssetFullDoc(
      String(findPlayerLevel.rewardId),
    );

    // console.log('getReward: ', getReward);

    let payload: CreateGameDataTrxnDto = {
      userId,
      source: GameDataSource.REWARD_SYSTEM,
      assetName: getData.assetData.assetName,
      assetType: getData.assetData.assetType,
      assetId: getData.assetData.assetId,
      assetDescription:
        getData.assetData.description !== null
          ? getData.assetData.description
          : undefined,
      quantity: getData.gameData.quantity,
      transactionType: GameDataTrxnType.CREDIT,
      isConsumable: getData.gameData.isConsumable,
      isTradable: getData.gameData.isTradable,
      expiresAt: getData.gameData.expiresAt,
    };

    if (getData.assetData.currencyType !== undefined) {
      payload.currencyType = getData.assetData.currencyType;
    }

    if (getData.assetData.rarity !== undefined) {
      payload.rarity = getData.assetData.rarity;
    }

    // create reward history transaction
    const rewardTrxn = await this.gameDataTrxnService.create(payload);

    await this.create({
      userId: String(findUser._id),
      prevLevel: findUser.level,
      currentLevel: findUser.level + 1,
      changedAt: new Date(Date.now()),
      gameDataTrnxId: rewardTrxn.id,
    });

    // console.log('createdLevelUpTrxn: ', createdLevelUpTrxn);

    // XP_required(level) = BaseXP × Multiplier ^ (level − 1)
    const NEXT_TARGET =
      findUser.levelTarget +
      Math.round(BASE_XP * Math.pow(MULTIPLIER, findUser.level));

    return await this.userService.updateById(String(findUser._id), {
      level: findUser.level + 1,
      levelTarget: NEXT_TARGET,
    });
  }

  // async updatePlayerLevel(userId: string) {
  //   const findUser = await this.userService.findByIdFullDoc(userId);

  //   if (
  //     findUser.totalXp === undefined ||
  //     findUser.levelTarget === undefined ||
  //     findUser.totalXp < findUser.levelTarget
  //   ) {
  //     return;
  //   }

  //   const findPlayerNewLevel = await this.pLevelService.findPlayerLevelFromXp(
  //     findUser.totalXp,
  //   );

  //   const levelArr = Array.from(
  //     { length: findPlayerNewLevel.level - findUser.level },
  //     (_, i) => i + findUser.level + 1,
  //   );

  //   console.log('levelArr: ', levelArr);

  //   if (levelArr.length < 1) {
  //     return;
  //   }

  //   await Promise.all(
  //     levelArr.map(async (lvl) => {
  //       const findLevel = await this.pLevelService.findByLevelNo(
  //         lvl,
  //         Language.ENGLISH,
  //       );

  //       const getData = await this.gameDataService.getGameAndAssetFullDoc(
  //         String(findLevel.rewardId),
  //       );

  //       let payload: CreateGameDataTrxnDto = {
  //         userId,
  //         source: GameDataSource.REWARD_SYSTEM,
  //         assetName: getData.assetData.assetName,
  //         assetType: getData.assetData.assetType,
  //         assetId: getData.assetData.assetId,
  //         assetDescription:
  //           getData.assetData.description !== null
  //             ? getData.assetData.description
  //             : undefined,
  //         quantity: getData.gameData.quantity,
  //         transactionType: GameDataTrxnType.CREDIT,
  //         isConsumable: getData.gameData.isConsumable,
  //         isTradable: getData.gameData.isTradable,
  //         expiresAt: getData.gameData.expiresAt,
  //       };

  //       if (getData.assetData.currencyType !== undefined) {
  //         payload.currencyType = getData.assetData.currencyType;
  //       }

  //       if (getData.assetData.rarity !== undefined) {
  //         payload.rarity = getData.assetData.rarity;
  //       }

  //       // create reward history transaction
  //       const rewardTrxn = await this.gameDataTrxnService.create(payload);

  //       console.log(`rewardTrxn-for-levle-${lvl}: `, rewardTrxn);

  //       await this.create({
  //         userId: String(findUser._id),
  //         prevLevel: lvl,
  //         currentLevel: lvl - 1,
  //         changedAt: new Date(Date.now()),
  //         gameDataTrnxId: rewardTrxn.id,
  //       });
  //     }),
  //   );

  //   const findPlayerNextLevel = await this.pLevelService.getPlayerLevelInfo(
  //     findPlayerNewLevel.level + 1,
  //   );

  //   console.log(`findPlayerNextLevel: `, findPlayerNextLevel);

  //   return await this.userService.updateById(String(findUser._id), {
  //     level: findPlayerNewLevel.level,
  //     levelTarget: findPlayerNextLevel.requiredXp,
  //   });
  // }
}
