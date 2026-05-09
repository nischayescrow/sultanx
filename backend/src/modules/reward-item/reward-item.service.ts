import { BadRequestException, Injectable } from '@nestjs/common';
import { RewardItemRepository } from './repositories/reward-item.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRewardItemDto,
  UpdateRewardItemDto,
} from './dto/reward-item.dto';
import { RewardItemDoc } from './types/reward-item.type';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class RewardItemService {
  constructor(private readonly rewardItemRepo: RewardItemRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid reward item id!');
      }

      const findDoc = await this.rewardItemRepo.findById(id);

      const data: RewardItemDoc = {
        id: findDoc.id,
        name: findDoc.name,
        type: findDoc.type,
        rarity: findDoc.rarity,
        description: findDoc.description,
        isActive: findDoc.isActive,
      };

      return { data };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async search(text: string, limit: number = 10, page: number = 0) {
    try {
      const findRewarditems = await this.rewardItemRepo.search(
        text,
        limit,
        page,
      );

      const data: RewardItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description,
        isActive: doc.isActive,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));

      return {
        data: data ?? [],
        total: findRewarditems.total,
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
      const findRewarditems = await this.rewardItemRepo.findAll(limit, page);

      const data: RewardItemDoc[] = findRewarditems.data.map((doc) => ({
        id: doc.id,
        name: doc.name,
        type: doc.type,
        rarity: doc.rarity,
        description: doc.description,
        isActive: doc.isActive,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
      }));

      return {
        data: data ?? [],
        total: findRewarditems.total,
        page,
        limit,
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRewardItemDto: CreateRewardItemDto) {
    try {
      const created = await this.rewardItemRepo.create(createRewardItemDto);

      return {
        message: 'Reward Item Created successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateRewardItemDto: UpdateRewardItemDto) {
    try {
      await this.findById(id);

      updateRewardItemDto = removeUndefined(updateRewardItemDto);

      if (updateRewardItemDto.name) {
        const findItem = await this.rewardItemRepo.findByName(
          updateRewardItemDto.name,
        );

        if (findItem && findItem.id !== findItem.id) {
          throw new BadRequestException(
            'Reward Item with give name already exist!',
          );
        }
      }

      const updated = await this.rewardItemRepo.update(id, updateRewardItemDto);

      return {
        message: 'Reward Item updated successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      await this.findById(id);

      const deleted = await this.rewardItemRepo.delete(id);

      return {
        message: 'Reward Item deleted successfully!',
      };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
