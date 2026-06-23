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

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.levelProgressRepo.findById(id);

      const data: LevelProgressDoc = {
        id: findDoc.id,
        user_id: findDoc.userId,
        prev_level: findDoc.prevLevel,
        current_level: findDoc.currentLevel,
        changed_at: findDoc.changedAt,
        gameData_trnx_id: findDoc.gameDataTrnxId,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const findDocs = await this.levelProgressRepo.findByUserId(user_id);

      const data: LevelProgressDoc[] = findDocs.map((doc) => ({
        id: doc.id,
        user_id: doc.userId,
        prev_level: doc.prevLevel,
        current_level: doc.currentLevel,
        changed_at: doc.changedAt,
        gameData_trnx_id: doc.gameDataTrnxId,
      }));

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async getUserLevelPopUp(user_id: string) {
    try {
      const findDocs = await this.levelProgressRepo.findByUserId(user_id);

      const findData = await this.gameDataService.getGameAndAssetData(
        String(findDocs[0].gameDataTrnxId),
        Language.ENGLISH,
      );

      const data: LevelProgressPopUp = {
        current_level: findDocs[0].currentLevel,
        assetType: findData.assetData.assetType,
        assetId: findData.assetData.assetId,
        amt_text: `+${findData.gameData.quantity}`,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLevelProgressDto: CreateLevelProgressDto) {
    try {
      const findRewardTrnx = await this.gameDataTrxnService.findById(
        createLevelProgressDto.gameDataTrnxId,
      );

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
      await this.findById(id);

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
      await this.findById(id);

      const deleted = await this.levelProgressRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const docs = await this.levelProgressRepo.findByUserId(user_id);

      if (!docs || docs.length < 1) {
        return;
      }

      await Promise.all(
        docs.map(async (doc) => {
          await this.deleteById(doc.id);
        }),
      );

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updatePlayerLevel(userId: string): Promise<void> {
    const findUser = await this.userService.findById(userId);
    const BASE_XP = parseFloat(process.env.LEVEL_BASE_XP!);
    const MULTIPLIER = parseFloat(process.env.LEVEL_MUTIPLIER!);

    if (!findUser || !findUser.data) {
      throw new NotFoundException('User do not found!');
    }

    if (
      findUser.data.totalXp === undefined ||
      findUser.data.level_target === undefined ||
      findUser.data.totalXp < findUser.data.level_target
    ) {
      return;
    }

    const findPlayerLevel = await this.pLevelService.findByLevelNo(
      findUser.data.level as number,
      Language.ENGLISH,
    );

    // console.log('findPlayerLevel: ', findPlayerLevel);

    const getData = await this.gameDataService.getGameAndAssetFullDoc(
      String(findPlayerLevel.data.reward_id),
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

    if (getData.gameData.currencyType !== undefined) {
      payload.currencyType = getData.gameData.currencyType;
    }

    if (getData.assetData.rarity !== undefined) {
      payload.rarity = getData.assetData.rarity;
    }

    // create reward history transaction
    const rewardTrxn = await this.gameDataTrxnService.create(payload);

    const createdLevelUpTrxn = await this.create({
      userId: findUser.data.id,
      prevLevel: findUser.data.level,
      currentLevel: findUser.data.level + 1,
      changedAt: new Date(Date.now()),
      gameDataTrnxId: rewardTrxn.id,
    });

    // console.log('createdLevelUpTrxn: ', createdLevelUpTrxn);

    // XP_required(level) = BaseXP × Multiplier ^ (level − 1)
    const NEXT_TARGET =
      findUser.data.level_target +
      Math.round(BASE_XP * Math.pow(MULTIPLIER, findUser.data.level));

    await this.userService.updateById(findUser.data.id, {
      level: findUser.data.level + 1,
      level_target: NEXT_TARGET,
    });
  }
}
