import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { Types } from 'mongoose';
import { Language } from '@/types/common.type';
import { AchievementProgressRepository } from '../achievement-progress/repositories/achievement-progress.repository';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import { UserRepository } from '../user/repositories/user.repository';
import {
  CreateAchievementDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { CreateAchmDocDto, UpdateAchmDocDto } from './dto/achievementDoc.dto';
import { AchievementRepository } from './repositories/achievement.repository';
import { Achievement, AchievementStatus } from './schemas/achievement.schema';
import {
  AchmDocType,
  AchievementFindAllResType,
  AchmFullDocType,
} from './types/achievement.type';
import { MongoEntity } from '../../types/common.type';
import { GamemodeService } from '../gamemode/gamemode.service';
import { UserService } from '../user/user.service';
import { AchievementProgressService } from '../achievement-progress/achievement-progress.service';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    @Inject(forwardRef(() => AchievementProgressService))
    private readonly achievementProgressService: AchievementProgressRepository,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  async findById(id: string): Promise<{ data: AchmFullDocType }> {
    const achievementId = id.trim();
    let achievement: MongoEntity<Achievement> | null = null;
    const cached = await this.redisService.get(`achievement:${achievementId}`);

    if (cached) {
      achievement = JSON.parse(cached) as MongoEntity<Achievement>;
    }

    if (!achievement) {
      achievement = await this.achievementRepo.findById(achievementId);
      await this.redisService.set(`achievement:${achievementId}`, achievement);
    }

    return { data: await this.toFullDocument(achievement) };
  }

  async search(
    text: string,
    limit = 10,
    page = 0,
  ): Promise<AchievementFindAllResType> {
    const achievements = await this.achievementRepo.search(
      text.trim(),
      limit,
      page,
    );

    return this.toListResponse(achievements, limit, page);
  }

  async findAll(limit = 10, page = 0): Promise<AchievementFindAllResType> {
    const achievements = await this.achievementRepo.findAll(limit, page);
    return this.toListResponse(achievements, limit, page);
  }

  async create(createAchievementDto: CreateAchievementDto) {
    const name = createAchievementDto.name.trim();
    const requiredTask = createAchievementDto.requiredTask.trim();

    await Promise.all([
      this.gameDataService.findById(createAchievementDto.rewardId),
      createAchievementDto.gameMode
        ? this.gameModeService.findById(createAchievementDto.gameMode)
        : Promise.resolve(),
    ]);

    const [arabicName, arabicRequiredTask] = await Promise.all([
      this.localService.translateText(name, Language.ARABIC),
      this.localService.translateText(requiredTask, Language.ARABIC),
    ]);

    const payload: CreateAchmDocDto = {
      name: { en: name, ar: arabicName },
      gameMode: createAchievementDto.gameMode ?? null,
      requiredTask: { en: requiredTask, ar: arabicRequiredTask },
      requiredAmount: createAchievementDto.requiredAmount,
      rewardId: createAchievementDto.rewardId,
      status: createAchievementDto.status ?? AchievementStatus.ACTIVE,
    };

    const created = await this.achievementRepo.create(payload);
    const userIds = await this.userService.findAllIds();
    await this.achievementProgressService.seedBatch(
      userIds.map((userId) => ({
        userId,
        achievementId: created._id,
      })),
    );
    await this.invalidateCaches();

    return {
      message: 'Achievement created successfully',
      id: String(created._id),
    };
  }

  async updateById(id: string, updateAchievementDto: UpdateAchievementDto) {
    const achievementId = id.trim();
    await this.achievementRepo.findById(achievementId);
    const payload: UpdateAchmDocDto = {};

    if (updateAchievementDto.name !== undefined) {
      const name = updateAchievementDto.name.trim();
      payload.name = {
        en: name,
        ar: await this.localService.translateText(name, Language.ARABIC),
      };
    }

    if (updateAchievementDto.gameMode !== undefined) {
      if (updateAchievementDto.gameMode) {
        await this.gameModeService.findById(updateAchievementDto.gameMode);
      }
      payload.gameMode = updateAchievementDto.gameMode;
    }

    if (updateAchievementDto.requiredTask !== undefined) {
      const requiredTask = updateAchievementDto.requiredTask.trim();
      payload.requiredTask = {
        en: requiredTask,
        ar: await this.localService.translateText(
          requiredTask,
          Language.ARABIC,
        ),
      };
    }

    if (updateAchievementDto.requiredAmount !== undefined) {
      payload.requiredAmount = updateAchievementDto.requiredAmount;
    }

    if (updateAchievementDto.rewardId !== undefined) {
      await this.gameDataService.findById(updateAchievementDto.rewardId);
      payload.rewardId = updateAchievementDto.rewardId;
    }

    if (updateAchievementDto.status !== undefined) {
      payload.status = updateAchievementDto.status;
    }

    await this.achievementRepo.update(achievementId, payload);
    await this.invalidateCaches(achievementId);

    return { message: 'Achievement updated successfully' };
  }

  async deleteById(id: string) {
    const achievementId = id.trim();
    await this.achievementRepo.deleteById(achievementId);
    await this.invalidateCaches(achievementId);

    return { message: 'Achievement deleted successfully' };
  }

  async getLinkedRewardNames(gameDataId: string): Promise<string[]> {
    return this.achievementRepo.findNamesByRewardId(gameDataId.trim());
  }

  private async toListResponse(
    achievements: { data: MongoEntity<Achievement>[]; total: number },
    limit: number,
    page: number,
  ): Promise<AchievementFindAllResType> {
    return {
      data: await Promise.all(
        achievements.data.map((achievement) =>
          this.toEnglishDocument(achievement),
        ),
      ),
      total: achievements.total,
      page,
      limit,
    };
  }

  private async toFullDocument(
    achievement: MongoEntity<Achievement>,
  ): Promise<AchmFullDocType> {
    const reward = await this.gameDataService.findById(
      String(achievement.rewardId),
    );

    return {
      id: String(achievement._id),
      name: achievement.name,
      gameMode: achievement.gameMode ?? null,
      requiredTask: achievement.requiredTask,
      requiredAmount: achievement.requiredAmount,
      rewardId: achievement.rewardId,
      rewardName: reward.data.assetData.assetName,
      quantity: reward.data.quantity,
      status: achievement.status ?? AchievementStatus.ACTIVE,
      createdAt: achievement.createdAt,
      updatedAt: achievement.updatedAt,
    };
  }

  private async toEnglishDocument(
    achievement: MongoEntity<Achievement>,
  ): Promise<AchmDocType> {
    const [reward, gameMode] = await Promise.all([
      this.gameDataService.findById(String(achievement.rewardId)),
      achievement.gameMode
        ? this.gameModeService.findById(String(achievement.gameMode))
        : Promise.resolve(null),
    ]);

    return {
      id: String(achievement._id),
      name: achievement.name.en,
      gameMode: achievement.gameMode ?? null,
      gameModeName: gameMode?.data.name.en,
      requiredTask: achievement.requiredTask.en,
      requiredAmount: achievement.requiredAmount,
      rewardId: achievement.rewardId,
      rewardName: reward.data.assetData.assetName.en,
      quantity: reward.data.quantity,
      status: achievement.status ?? AchievementStatus.ACTIVE,
      createdAt: achievement.createdAt,
      updatedAt: achievement.updatedAt,
    };
  }

  private async invalidateCaches(id?: string): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`achievement:${id}`) : Promise.resolve(),
      this.redisService.delPattern('achievement:*'),
      this.redisService.delPattern('achievement-progress:user:*'),
      this.redisService.delPattern('achievement-progress:userId:*'),
    ]);
  }
}
