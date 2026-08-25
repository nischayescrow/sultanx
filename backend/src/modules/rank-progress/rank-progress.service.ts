import { Injectable, NotFoundException } from '@nestjs/common';
import { RankProgressRepository } from './repositories/rank-progress.repository';
import {
  CreateRankProgressDto,
  UpdateRankProgressDto,
} from './dto/create-rank-progress.dto';
import { GameDataTrxnService } from '../game-data-transaction/game-data-transaction.service';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { RankProgress } from './schemas/rank-progress.schema';

@Injectable()
export class RankProgressService {
  constructor(
    private readonly rankProgressRepo: RankProgressRepository,
    private readonly gameDataTrxnService: GameDataTrxnService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankProgress>> {
    try {
      const findRankDoc = await this.rankProgressRepo.findById(id, projection);

      return findRankDoc;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    user_id: string,
    projection?: MongoProjection,
  ): Promise<MongoEntity<RankProgress>[]> {
    try {
      const findRankDocs = await this.rankProgressRepo.findByUserId(
        user_id,
        projection,
      );

      return findRankDocs;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createRankProgressDto: CreateRankProgressDto) {
    try {
      if (createRankProgressDto.gameDataTrnxId) {
        await this.gameDataTrxnService.findById(
          String(createRankProgressDto.gameDataTrnxId),
        );
      }

      const created = await this.rankProgressRepo.create(createRankProgressDto);

      return created;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  /**
   * Internal bulk insert. Does not require game-data-trxn rows to exist yet
   * (ids are pre-allocated; the queue worker inserts the audit trxns).
   */
  async createMany(docs: CreateRankProgressDto[]): Promise<void> {
    await this.rankProgressRepo.createMany(docs);
  }

  async updateById(id: string, updateRankProgressDto: UpdateRankProgressDto) {
    try {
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
      const deleted = await this.rankProgressRepo.delete(id);

      return deleted;
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteByUserId(user_id: string) {
    try {
      await this.rankProgressRepo.deleteByUserId(user_id);

      return { status: true };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
