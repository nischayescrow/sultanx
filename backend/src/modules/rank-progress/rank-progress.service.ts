import { BadRequestException, Injectable } from '@nestjs/common';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import { isObjectIdOrHexString } from 'mongoose';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from './dto/create-rank-progress.dto';

@Injectable()
export class RankProgressService {
  constructor(private readonly rankProgressRepo: RankProgressRepository) {}

  async findById(id: string) {
    try {
      const isObjectId = isObjectIdOrHexString(id);

      if (!isObjectId) {
        throw new BadRequestException('Invalid document id!');
      }

      const findUser = await this.rankProgressRepo.findById(id);

      return { data: findUser };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(user_id: string) {
    try {
      const findUser = await this.rankProgressRepo.findByUserId(user_id);

      return { data: findUser };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRankProgressDto: CreateRankProgressDto) {
    try {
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
}
