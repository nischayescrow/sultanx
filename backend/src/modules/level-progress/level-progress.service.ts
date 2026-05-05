import { BadRequestException, Injectable } from '@nestjs/common';
import { isObjectIdOrHexString } from 'mongoose';
import { LevelProgressRepository } from './repositories/level-progress.repository';
import {
  CreateLevelProgressDto,
  UpdateLevelProgressDto,
} from './dto/level-progress.dto';

@Injectable()
export class LevelProgressService {
  constructor(private readonly levelProgressRepo: LevelProgressRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findDoc = await this.levelProgressRepo.findById(id);

      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const findDoc = await this.levelProgressRepo.findByUserId(user_id);

      return { data: findDoc };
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
