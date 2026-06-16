import { BadRequestException, Injectable } from '@nestjs/common';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from './dto/create-rank-progress.dto';
import { RewardTransactionService } from '../reward-transaction/reward-transaction.service';
import { RankProgressDocType } from './types/rank-progress.type';

@Injectable()
export class RankProgressService {
  constructor(
    private readonly rankProgressRepo: RankProgressRepository,
    private readonly rewardTrnxService: RewardTransactionService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid Rank progress document id!');
      }

      const findRankDoc = await this.rankProgressRepo.findById(id);

      const data: RankProgressDocType = {
        id: findRankDoc.id,
        user_id: findRankDoc.user_id,
        prev_rank: findRankDoc.prev_rank,
        current_rank: findRankDoc.current_rank,
        changed_at: findRankDoc.changed_at,
        reward_trnx_id: findRankDoc.reward_trnx_id,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const findRankDocs = await this.rankProgressRepo.findByUserId(user_id);

      const data: RankProgressDocType[] = findRankDocs.map((doc) => ({
        id: doc.id,
        user_id: doc.user_id,
        prev_rank: doc.prev_rank,
        current_rank: doc.current_rank,
        changed_at: doc.changed_at,
        reward_trnx_id: doc.reward_trnx_id,
      }));

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRankProgressDto: CreateRankProgressDto) {
    try {
      const findRewardTrnx = await this.rewardTrnxService.findById(
        String(createRankProgressDto.reward_trnx_id),
      );

      const created = await this.rankProgressRepo.create(createRankProgressDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRankProgressDto: UpdateRankProgressDto) {
    try {
      await this.findById(id);

      const updated = await this.rankProgressRepo.update(
        id,
        updateRankProgressDto,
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

      const deleted = await this.rankProgressRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      const docs = await this.rankProgressRepo.findByUserId(user_id);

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
}
