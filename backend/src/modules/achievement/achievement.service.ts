import { BadRequestException, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { GamemodeService } from '../gamemode/gamemode.service';
import { AchmDocType } from './types/achievement.type';
import { RewardService } from '../reward/reward.service';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly gameModeService: GamemodeService,
    private readonly rewardService: RewardService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Achievement document id!');
      }

      const findDoc = await this.achievementRepo.findById(id);

      const data: AchmDocType = {
        id: findDoc.id,
        name: findDoc.name,
        game_mode: findDoc.game_mode,
        requiredTask: findDoc.requiredTask,
        requiredAmount: findDoc.requiredAmount,
        reward_id: findDoc.reward_id,
        createdAt: findDoc.createdAt,
        updatedAt: findDoc.updatedAt,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByGameMode(id: string) {
    try {
      const findDoc = await this.achievementRepo.findByGameMode(id);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findPlayerAchm = await this.achievementRepo.search(
        text,
        limit,
        page,
      );

      const data: AchmDocType[] = await Promise.all(
        findPlayerAchm.data.map(async (doc) => {
          const findReward = doc.reward_id
            ? await this.rewardService.search(String(doc.reward_id))
            : null;

          let data: AchmDocType = {
            id: doc.id,
            name: doc.name,
            requiredTask: doc.requiredTask,
            requiredAmount: doc.requiredAmount,
            reward_id: doc.reward_id,
            reward_name: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.game_mode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.game_mode),
            );

            data.game_mode = findGameMode.data.name;
          }

          return data;
        }),
      );

      return {
        data,
        total: findPlayerAchm.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(limit: number = 10, page: number = 0) {
    try {
      const findPlayerAchm = await this.achievementRepo.findAll(limit, page);

      const data: AchmDocType[] = await Promise.all(
        findPlayerAchm.data.map(async (doc) => {
          const findReward = doc.reward_id
            ? await this.rewardService.search(String(doc.reward_id))
            : null;

          let data: AchmDocType = {
            id: doc.id,
            name: doc.name,
            requiredTask: doc.requiredTask,
            requiredAmount: doc.requiredAmount,
            reward_id: doc.reward_id,
            reward_name: (findReward?.data[0].item_name ??
              findReward?.data[0].currency_name ??
              '') as string,
            quantity: findReward?.data[0].quantity ?? 0,
            createdAt: doc.createdAt,
            updatedAt: doc.updatedAt,
          };

          if (doc.game_mode) {
            const findGameMode = await this.gameModeService.findById(
              String(doc.game_mode),
            );

            data.game_mode = findGameMode.data.name;
          }

          return data;
        }),
      );

      return {
        data,
        total: findPlayerAchm.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createAchievementDto: CreateAchievementDto) {
    try {
      const findReward = await this.rewardService.findById(
        String(createAchievementDto.reward_id),
      );

      const created = await this.achievementRepo.create(createAchievementDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateAchievementDto: UpdateAchievementDto) {
    try {
      await this.findById(id);

      if (updateAchievementDto.reward_id) {
        const findReward = await this.rewardService.findById(
          String(updateAchievementDto.reward_id),
        );
      }

      const updated = await this.achievementRepo.update(
        id,
        updateAchievementDto,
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

      const deleted = await this.achievementRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
