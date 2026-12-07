import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Language } from '@/types/common.type';
import { GameDataService } from '../game-data/game-data.service';
import { LocalizationService } from '../localization/localization.service';
import { RedisService } from '../redis/redis.service';
import {
  CreateAchievementDto,
  CreateAchievementTierDto,
  UpdateAchievementDto,
} from './dto/achievement.dto';
import { CreateAchmDocDto, UpdateAchmDocDto } from './dto/achievementDoc.dto';
import { AchievementRepository } from './repositories/achievement.repository';
import { Achievement } from './schemas/achievement.schema';
import {
  AchmDocType,
  AchievementFindAllResType,
  AchmFullDocType,
  AchievementTaskKey,
  AchievementTierType,
} from './types/achievement.type';
import { MongoEntity } from '../../types/common.type';
import { GamemodeService } from '../gamemode/gamemode.service';

@Injectable()
export class AchievementService {
  constructor(
    private readonly achievementRepo: AchievementRepository,
    @Inject(forwardRef(() => GamemodeService))
    private readonly gameModeService: GamemodeService,
    @Inject(forwardRef(() => GameDataService))
    private readonly gameDataService: GameDataService,
    private readonly redisService: RedisService,
    private readonly localService: LocalizationService,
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
    const taskKey = createAchievementDto.taskKey;

    await this.assertTaskKeyAvailable(taskKey);
    await this.gameModeService.findById(createAchievementDto.gameMode);
    await this.validateTiers(createAchievementDto.tiers);

    const [arabicName, arabicRequiredTask, localizedTiers] = await Promise.all([
      this.localService.translateText(name, Language.ARABIC),
      this.localService.translateText(requiredTask, Language.ARABIC),
      this.localizeTiers(createAchievementDto.tiers),
    ]);

    const payload: CreateAchmDocDto = {
      taskKey,
      name: { en: name, ar: arabicName },
      requiredTask: { en: requiredTask, ar: arabicRequiredTask },
      gameMode: createAchievementDto.gameMode,
      tiers: localizedTiers,
    };

    const created = await this.achievementRepo.create(payload);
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

    if (updateAchievementDto.taskKey !== undefined) {
      await this.assertTaskKeyAvailable(
        updateAchievementDto.taskKey,
        achievementId,
      );
      payload.taskKey = updateAchievementDto.taskKey;
    }

    if (updateAchievementDto.name !== undefined) {
      const name = updateAchievementDto.name.trim();
      payload.name = {
        en: name,
        ar: await this.localService.translateText(name, Language.ARABIC),
      };
    }

    if (updateAchievementDto.gameMode !== undefined) {
      await this.gameModeService.findById(updateAchievementDto.gameMode);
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

    if (updateAchievementDto.tiers !== undefined) {
      await this.validateTiers(updateAchievementDto.tiers);
      payload.tiers = await this.localizeTiers(updateAchievementDto.tiers);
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

  private async assertTaskKeyAvailable(
    taskKey: AchievementTaskKey,
    excludeId?: string,
  ): Promise<void> {
    const existing = await this.achievementRepo.findByTaskKey(taskKey);
    if (existing && (!excludeId || String(existing._id) !== excludeId)) {
      throw new ConflictException(
        `Achievement with taskKey ${taskKey} already exists`,
      );
    }
  }

  private async validateTiers(
    tiers: CreateAchievementTierDto[],
  ): Promise<void> {
    if (!tiers?.length) {
      throw new BadRequestException('At least one tier is required');
    }

    const tierNumbers = new Set<number>();
    for (const tier of tiers) {
      if (tierNumbers.has(tier.tier)) {
        throw new BadRequestException(`Duplicate tier number: ${tier.tier}`);
      }
      tierNumbers.add(tier.tier);
      await this.gameDataService.findById(tier.rewardId);
    }
  }

  private async localizeTiers(tiers: CreateAchievementTierDto[]) {
    return Promise.all(
      tiers.map(async (tier) => {
        const requiredTask = tier.requiredTask.trim();
        return {
          tier: tier.tier,
          requiredAmount: tier.requiredAmount,
          requiredTask: {
            en: requiredTask,
            ar: await this.localService.translateText(
              requiredTask,
              Language.ARABIC,
            ),
          },
          rewardId: tier.rewardId,
        };
      }),
    );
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
    const tiers: AchievementTierType[] = await Promise.all(
      (achievement.tiers ?? []).map(async (tier) => {
        const reward = await this.gameDataService.findById(
          String(tier.rewardId),
        );
        return {
          tier: tier.tier,
          requiredAmount: tier.requiredAmount,
          requiredTask: tier.requiredTask,
          rewardId: tier.rewardId,
          rewardName: reward.data.assetData.assetName,
          quantity: reward.data.quantity,
        };
      }),
    );

    return {
      id: String(achievement._id),
      taskKey: achievement.taskKey,
      name: achievement.name,
      requiredTask: achievement.requiredTask,
      gameMode: achievement.gameMode,
      tiers,
      createdAt: achievement.createdAt,
      updatedAt: achievement.updatedAt,
    };
  }

  private async toEnglishDocument(
    achievement: MongoEntity<Achievement>,
  ): Promise<AchmDocType> {
    const gameMode = await this.gameModeService.findById(
      String(achievement.gameMode),
    );

    return {
      id: String(achievement._id),
      taskKey: achievement.taskKey,
      name: achievement.name.en,
      requiredTask: achievement.requiredTask.en,
      gameMode: achievement.gameMode,
      gameModeName: gameMode?.data.name.en,
      tierCount: achievement.tiers?.length ?? 0,
      createdAt: achievement.createdAt,
      updatedAt: achievement.updatedAt,
    };
  }

  private async invalidateCaches(id?: string): Promise<void> {
    await Promise.all([
      id ? this.redisService.del(`achievement:${id}`) : Promise.resolve(),
      this.redisService.del('achievement:all'),
      this.redisService.delPattern('achievement:*'),
      this.redisService.delPattern('achievement-progress:*'),
    ]);
  }

  /** True when any document still references this game mode. */
  async isGameModeUsed(gameModeId: string): Promise<boolean> {
    return this.achievementRepo.existsByGameMode(gameModeId);
  }
}
