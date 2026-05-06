import { BadRequestException, Injectable } from '@nestjs/common';
import { AchievementRepository } from './repositories/achievement.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';

@Injectable()
export class AchievementService {
  constructor(private readonly achievementRepo: AchievementRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.achievementRepo.findById(id);

      return { data: findDoc };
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

  async create(createAchievementDto: CreateAchievementDto) {
    try {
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
