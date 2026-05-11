import { BadRequestException, Injectable } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { LevelProgressDoc } from './types/level-progress.type';

@Injectable()
export class LevelProgressService {
  constructor(
    private readonly levelProgressRepo: LevelProgressRepository,
    private readonly rewardTrnxService: RewardTransactionService,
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
      const findDoc = await this.levelProgressRepo.findByUserId(user_id);

      const data: LevelProgressDoc[] = findDoc.map((doc) => ({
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

  async create(createLevelProgressDto: CreateLevelProgressDto) {
    try {
      const findRewardTrnx = await this.rewardTrnxService.findById(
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
}
