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
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import {
  LevelProgressDoc,
  LevelProgressPopUp,
} from './types/level-progress.type';
import { UserService } from '../user/user.service';
import { PlayerlevelService } from '../playerlevel/playerlevel.service';
import { RewardService } from '../gameData/gameData.service';
import { CreateRewardTrxnDto } from '../reward-transaction/dto/reward-transaction.dto';
import {
  RewardCurrType,
  RewardType,
} from '../gameData/schemas/gameData.schema';
import { RewardReason } from '../reward-transaction/schemas/reward-transaction.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { UserDocType } from '../user/types/user.type';
import { ItemRarity, ItemType } from '../assetData/schemas/item.schema';
import { Language } from '../game-setting/schemas/game-setting.schema';
import { LocalizedTextType } from '../localization/types/localized.type';

@Injectable()
export class LevelProgressService {
  constructor(
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly levelProgressRepo: LevelProgressRepository,
    private readonly pLevelService: PlayerlevelService,
    private readonly rewardService: RewardService,
    private readonly rewardTrxnService: RewardTransactionService,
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
        user_id: findDoc.user_id,
        prev_level: findDoc.prev_level,
        current_level: findDoc.current_level,
        changed_at: findDoc.changed_at,
        reward_trnx_id: findDoc.reward_trnx_id,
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
        user_id: doc.user_id,
        prev_level: doc.prev_level,
        current_level: doc.current_level,
        changed_at: doc.changed_at,
        reward_trnx_id: doc.reward_trnx_id,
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

      const findReward = await this.rewardService.getRewardAndItem(
        String(findDocs[0].reward_trnx_id),
        Language.ENGLISH,
      );

      const data: LevelProgressPopUp = {
        current_level: findDocs[0].current_level,
        reward_type:
          findReward.reward.reward_type === RewardType.ITEM
            ? (findReward.item?.type as ItemType)
            : (findReward.reward.currency_type as RewardCurrType),
        image_no: findReward.reward.image_no,
        amt_text: `+${findReward.reward.quantity}`,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createLevelProgressDto: CreateLevelProgressDto) {
    try {
      const findRewardTrnx = await this.rewardTrxnService.findById(
        createLevelProgressDto.reward_trnx_id,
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

  async updatePlayerLevel(user_id: string): Promise<void> {
    const findUser = await this.userService.findById(user_id);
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

    const getReward = await this.rewardService.getRewardAndItemFullDoc(
      String(findPlayerLevel.data.reward_id),
    );

    // console.log('getReward: ', getReward);

    const isItem = getReward.reward.reward_type === RewardType.ITEM;

    let payload: CreateRewardTrxnDto = {
      user_id,
      reward_date: new Date(Date.now()),
      reward_name:
        isItem && getReward.item
          ? getReward.item.name
          : (getReward.reward.currency?.name as LocalizedTextType),
      reward_type: getReward.reward.reward_type,
      reward_reason: RewardReason.LEVEL_UP,
      item_type: isItem ? (getReward?.item?.type as ItemType) : undefined,
      currency_type: getReward.reward.currency?.type,
      image_no: getReward.reward.image_no,
      reward_description:
        isItem && getReward.item
          ? getReward.item.description
          : (getReward.reward.currency?.name as LocalizedTextType),
      item_rarity: isItem ? (getReward?.item?.rarity as ItemRarity) : undefined,
      quantity: getReward.reward.quantity,
      isConsumable: getReward.reward.isConsumable,
      isTradable: getReward.reward.isTradable,
      expiresAt: getReward.reward.expiresAt,
    };

    payload = removeUndefined(payload) as CreateRewardTrxnDto;

    // create reward history transaction
    const rewardTrxn = await this.rewardTrxnService.create(payload);

    const createdLevelUpTrxn = await this.create({
      user_id: findUser.data.id,
      prev_level: findUser.data.level,
      current_level: findUser.data.level + 1,
      changed_at: new Date(Date.now()),
      reward_trnx_id: rewardTrxn.id,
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
