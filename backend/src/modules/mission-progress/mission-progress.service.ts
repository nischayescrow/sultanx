import { BadRequestException, Injectable } from '@nestjs/common';
import { MissionProgressRepository } from './repositories/mission-progress.repository';
import { MissionService } from '../mission/mission.service';
import {
  CreateMissionProgressDto,
  UpdateMissionProgressDto,
} from './dto/mission-progress.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { MissionProgress } from './schemas/mission-progress.schema';
import { removeUndefined } from '@/utils/helperFunctions';

@Injectable()
export class MissionProgressService {
  constructor(
    private readonly progressRepo: MissionProgressRepository,
    private readonly missionService: MissionService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<MissionProgress> }> {
    try {
      const findDoc = await this.progressRepo.findById(id, projection);
      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findByUserId(
    userId: string,
  ): Promise<{ data: MongoEntity<MissionProgress>[] }> {
    try {
      const docs = await this.progressRepo.findByUserId(userId);
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<MissionProgress>[]; total: number }> {
    try {
      return await this.progressRepo.findAll(limit, page);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createDto: CreateMissionProgressDto) {
    try {
      await this.missionService.findById(createDto.missionId);

      const existing = await this.progressRepo.findOneByUserAndMission(
        createDto.userId,
        createDto.missionId,
      );
      if (existing) {
        throw new BadRequestException(
          'Mission progress already exists for this user and mission',
        );
      }

      return await this.progressRepo.create(createDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateDto: UpdateMissionProgressDto) {
    try {
      const payload = removeUndefined<UpdateMissionProgressDto>(updateDto);

      if (payload.missionId) {
        await this.missionService.findById(payload.missionId);
      }

      if (payload.userId || payload.missionId) {
        const current = await this.progressRepo.findById(id);
        const userId = payload.userId ?? String(current.userId);
        const missionId = payload.missionId ?? String(current.missionId);
        const existing = await this.progressRepo.findOneByUserAndMission(
          userId,
          missionId,
        );
        if (existing && String(existing._id) !== id) {
          throw new BadRequestException(
            'Mission progress already exists for this user and mission',
          );
        }
      }

      return await this.progressRepo.update(id, payload);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      return await this.progressRepo.delete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
