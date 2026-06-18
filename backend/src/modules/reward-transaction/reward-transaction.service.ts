import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardTrxnRepository } from './repositories/reward-transaction.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardTrxnDto,
  UpdateRewardTrxnDto,
} from './dto/reward-transaction.dto';
import { removeUndefined } from '@/utils/helperFunctions';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class RewardTransactionService {
  constructor(
    private readonly rewardTrxnRepo: RewardTrxnRepository,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.rewardTrxnRepo.findById(id);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardTrxnDto: CreateRewardTrxnDto) {
    try {
      const created = await this.rewardTrxnRepo.create(createRewardTrxnDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardTrxnDto: UpdateRewardTrxnDto) {
    try {
      await this.findById(id);

      updateRewardTrxnDto = removeUndefined(updateRewardTrxnDto);

      const updated = await this.rewardTrxnRepo.update(id, updateRewardTrxnDto);

      //remove data from redis
      await this.redisService.del(`rewardTrxnData:${id}`);
      await this.redisService.delPattern(`playerInventoryData:*`);
      await this.redisService.del(
        `playerInventoryData:user:full:${updated.user_id}`,
      );
      await this.redisService.del(
        `playerInventoryData:user:${updated.user_id}`,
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

      const deleted = await this.rewardTrxnRepo.delete(id);

      //remove data from redis
      await this.redisService.del(`rewardTrxnData:${id}`);
      await this.redisService.delPattern(`playerInventoryData:*`);
      await this.redisService.del(
        `playerInventoryData:user:full:${deleted.user_id}`,
      );
      await this.redisService.del(
        `playerInventoryData:user:${deleted.user_id}`,
      );

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
