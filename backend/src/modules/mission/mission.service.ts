import { BadRequestException, Injectable } from '@nestjs/common';
import { Language, MongoEntity } from '@/types/common.type';
import { removeUndefined } from '@/utils/helperFunctions';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { SeasonService } from '../season/season.service';
import { CreateMissionDto, UpdateMissionDto } from './dto/mission.dto';
import {
  CreateMissionDocDto,
  UpdateMissionDocDto,
} from './dto/missionDoc.dto';
import { MissionRepository } from './repositories/mission.repository';
import { Mission } from './schemas/mission.schema';
import {
  MissionDifficulty,
  MissionDoc,
  MissionFindAllResType,
  MissionFullDoc,
} from './types/mission.type';

@Injectable()
export class MissionService {
  constructor(
    private readonly missionRepo: MissionRepository,
    private readonly seasonService: SeasonService,
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
  ) {}

  /**
   * Invalidate the exact Redis keys the user backend MissionService uses,
   * so clients never see stale mission catalog data.
   */
  private async invalidateListCaches(seasonId?: number) {
    const ops: Promise<unknown>[] = [
      this.redisService.del('mission:list:active'),
      this.redisService.delPattern('mission:list:all:*'),
    ];

    if (seasonId !== undefined) {
      ops.push(this.redisService.del(`mission:list:season:${seasonId}`));
    } else {
      ops.push(this.redisService.delPattern('mission:list:season:*'));
    }

    await Promise.all(ops);
  }

  private async invalidateCaches(id?: string, seasonId?: number) {
    await Promise.all([
      id ? this.redisService.del(`mission:${id}`) : Promise.resolve(),
      this.invalidateListCaches(seasonId),
    ]);
  }

  /** e.g. "100 Coins" — quantity + asset name for admin list/detail. */
  private async resolveRewardName(rewardId: string): Promise<string> {
    try {
      const reward = await this.gameDataService.findById(rewardId);
      const nameRaw = reward.data.assetData?.assetName;
      const name =
        typeof nameRaw === 'string' ? nameRaw : (nameRaw?.en ?? rewardId);
      const quantity = reward.data.quantity ?? 0;
      return `${quantity} ${name}`;
    } catch {
      return rewardId;
    }
  }

  private async toEnglishDocument(
    doc: MongoEntity<Mission>,
  ): Promise<MissionDoc> {
    const rewardId = String(doc.rewardId);
    return {
      id: String(doc._id),
      missionId: doc.missionId,
      seasonId: doc.seasonId,
      type: doc.type,
      week: doc.week ?? null,
      day: doc.day ?? null,
      taskType: doc.taskType,
      mode: doc.mode,
      matchType: doc.matchType,
      target: doc.target,
      missionText: doc.missionText?.en ?? '',
      rewardId,
      rewardName: await this.resolveRewardName(rewardId),
      difficulty: doc.difficulty,
      isActive: doc.isActive,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  private async toFullDocument(
    doc: MongoEntity<Mission>,
  ): Promise<MissionFullDoc> {
    const rewardId = String(doc.rewardId);
    return {
      id: String(doc._id),
      missionId: doc.missionId,
      seasonId: doc.seasonId,
      type: doc.type,
      week: doc.week ?? null,
      day: doc.day ?? null,
      taskType: doc.taskType,
      mode: doc.mode,
      matchType: doc.matchType,
      target: doc.target,
      missionText: doc.missionText,
      rewardId,
      rewardName: await this.resolveRewardName(rewardId),
      difficulty: doc.difficulty,
      isActive: doc.isActive,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
    };
  }

  async findById(id: string): Promise<{ data: MissionFullDoc }> {
    const missionId = id.trim();
    let mission: MongoEntity<Mission> | null = null;
    const cached = await this.redisService.get(`mission:${missionId}`);

    if (cached) {
      mission = JSON.parse(cached) as MongoEntity<Mission>;
    }

    if (!mission) {
      mission = await this.missionRepo.findById(missionId);
      await this.redisService.set(`mission:${missionId}`, mission);
    }

    return { data: await this.toFullDocument(mission) };
  }

  async findAll(limit = 10, page = 0): Promise<MissionFindAllResType> {
    const result = await this.missionRepo.findAll(limit, page);
    return {
      data: await Promise.all(
        result.data.map((doc) => this.toEnglishDocument(doc)),
      ),
      total: result.total,
      page,
      limit,
    };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<MissionFindAllResType> {
    const result = await this.missionRepo.search(text.trim(), limit, page);
    return {
      data: await Promise.all(
        result.data.map((doc) => this.toEnglishDocument(doc)),
      ),
      total: result.total,
      page,
      limit,
    };
  }

  async create(createDto: CreateMissionDto) {
    await Promise.all([
      this.seasonService.findBySeasonId(createDto.seasonId),
      this.gameDataService.findById(createDto.rewardId),
    ]);

    const existing = await this.missionRepo.findBySeasonAndMissionId(
      createDto.seasonId,
      createDto.missionId,
    );
    if (existing) {
      throw new BadRequestException(
        `Mission "${createDto.missionId}" already exists in season "${createDto.seasonId}"`,
      );
    }

    const missionTextEn = createDto.missionText.trim();
    const missionTextAr = await this.localService.translateText(
      missionTextEn,
      Language.ARABIC,
    );

    const payload: CreateMissionDocDto = {
      missionId: createDto.missionId,
      seasonId: createDto.seasonId,
      type: createDto.type,
      week: createDto.week ?? null,
      day: createDto.day ?? null,
      taskType: createDto.taskType,
      mode: createDto.mode,
      matchType: createDto.matchType,
      target: createDto.target,
      missionText: { en: missionTextEn, ar: missionTextAr },
      rewardId: createDto.rewardId,
      difficulty: createDto.difficulty ?? MissionDifficulty.EASY,
      isActive: createDto.isActive ?? true,
    };

    const created = await this.missionRepo.create(payload);
    await this.invalidateCaches(String(created._id), createDto.seasonId);

    return {
      message: 'Mission created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateDto: UpdateMissionDto) {
    const missionMongoId = id.trim();
    const current = await this.missionRepo.findById(missionMongoId);
    const cleaned = removeUndefined<UpdateMissionDto>(updateDto);
    const payload: UpdateMissionDocDto = {};

    if (cleaned.seasonId !== undefined) {
      await this.seasonService.findBySeasonId(cleaned.seasonId);
      payload.seasonId = cleaned.seasonId;
    }

    if (cleaned.rewardId !== undefined) {
      await this.gameDataService.findById(cleaned.rewardId);
      payload.rewardId = cleaned.rewardId;
    }

    if (cleaned.missionId !== undefined) {
      payload.missionId = cleaned.missionId;
    }

    if (
      cleaned.missionId !== undefined ||
      cleaned.seasonId !== undefined
    ) {
      const seasonId = cleaned.seasonId ?? current.seasonId;
      const missionId = cleaned.missionId ?? current.missionId;
      const existing = await this.missionRepo.findBySeasonAndMissionId(
        seasonId,
        missionId,
      );
      if (existing && String(existing._id) !== missionMongoId) {
        throw new BadRequestException(
          `Mission "${missionId}" already exists in season "${seasonId}"`,
        );
      }
    }

    if (cleaned.type !== undefined) payload.type = cleaned.type;
    if (cleaned.week !== undefined) payload.week = cleaned.week;
    if (cleaned.day !== undefined) payload.day = cleaned.day;
    if (cleaned.taskType !== undefined) payload.taskType = cleaned.taskType;
    if (cleaned.mode !== undefined) payload.mode = cleaned.mode;
    if (cleaned.matchType !== undefined) payload.matchType = cleaned.matchType;
    if (cleaned.target !== undefined) payload.target = cleaned.target;
    if (cleaned.difficulty !== undefined) payload.difficulty = cleaned.difficulty;
    if (cleaned.isActive !== undefined) payload.isActive = cleaned.isActive;

    if (cleaned.missionText !== undefined) {
      const missionTextEn = cleaned.missionText.trim();
      payload.missionText = {
        en: missionTextEn,
        ar: await this.localService.translateText(
          missionTextEn,
          Language.ARABIC,
        ),
      };
    }

    await this.missionRepo.update(missionMongoId, payload);
    await Promise.all([
      this.invalidateCaches(missionMongoId, current.seasonId),
      cleaned.seasonId !== undefined && cleaned.seasonId !== current.seasonId
        ? this.invalidateListCaches(cleaned.seasonId)
        : Promise.resolve(),
    ]);

    return { message: 'Mission updated successfully' };
  }

  async deleteById(id: string) {
    const missionMongoId = id.trim();
    const deleted = await this.missionRepo.deleteById(missionMongoId);
    await this.invalidateCaches(missionMongoId, deleted.seasonId);
    return { message: 'Mission deleted successfully' };
  }
}
