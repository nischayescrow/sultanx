import { BadRequestException, Injectable } from '@nestjs/common';
import { MissionRepository } from './repositories/mission.repository';
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { Mission } from './schemas/mission.schema';
import { removeUndefined } from '@/utils/helperFunctions';
import { GameDataService } from '../gameData/gameData.service';

@Injectable()
export class MissionService {
  constructor(
    private readonly missionRepo: MissionRepository,
    private readonly gameDataService: GameDataService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<Mission> }> {
    try {
      const findDoc = await this.missionRepo.findById(id, projection);
      return { data: findDoc };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findActive(): Promise<{ data: MongoEntity<Mission>[] }> {
    try {
      const docs = await this.missionRepo.findActive();
      return { data: docs };
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async findAll(
    limit = 10,
    page = 0,
  ): Promise<{ data: MongoEntity<Mission>[]; total: number }> {
    try {
      return await this.missionRepo.findAll(limit, page);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async create(createMissionDto: CreateMissionDto) {
    try {
      await this.gameDataService.findById(createMissionDto.rewardId);

      const existing = await this.missionRepo.findByMissionId(
        createMissionDto.missionId,
      );
      if (existing) {
        throw new BadRequestException(
          `Mission with missionId "${createMissionDto.missionId}" already exists`,
        );
      }

      return await this.missionRepo.create(createMissionDto);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async updateById(id: string, updateMissionDto: UpdateMissionDto) {
    try {
      const payload = removeUndefined<UpdateMissionDto>(updateMissionDto);

      if (payload.rewardId) {
        await this.gameDataService.findById(payload.rewardId);
      }

      if (payload.missionId !== undefined) {
        const existing = await this.missionRepo.findByMissionId(
          payload.missionId,
        );
        if (existing && String(existing._id) !== id) {
          throw new BadRequestException(
            `Mission with missionId "${payload.missionId}" already exists`,
          );
        }
      }

      return await this.missionRepo.update(id, payload);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }

  async deleteById(id: string) {
    try {
      return await this.missionRepo.delete(id);
    } catch (error) {
      console.log(error);
      throw error;
    }
  }
}
