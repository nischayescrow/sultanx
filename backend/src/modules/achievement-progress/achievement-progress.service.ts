import { forwardRef, Inject, Injectable } from '@nestjs/common';
import { MongoEntity, MongoProjection } from '@/types/common.type';
import { RedisService } from '../redis/redis.service';
import { UserService } from '../user/user.service';
import {
  CreateAchievementProgressDto,
  UpdateAchievementProgressDto,
} from './dto/achievement-progress.dto';
import { AchievementProgressRepository } from './repositories/achievement-progress.repository';
import {
  AchievementProgress,
  createEmptyAchievementTasks,
} from './schemas/achievement-progress.schema';
import { AchievementSeedResult } from './types/achievement-progress.type';

@Injectable()
export class AchievementProgressService {
  constructor(
    private readonly achievementProgressRepository: AchievementProgressRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
  ) {}

  async findById(
    id: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> }> {
    const progressId = id.trim();

    if (!projection) {
      const cached = await this.redisService.get(
        `achievement-progress:${progressId}`,
      );
      if (cached) {
        return {
          data: JSON.parse(cached) as MongoEntity<AchievementProgress>,
        };
      }
    }

    const data = await this.achievementProgressRepository.findById(
      progressId,
      projection,
    );

    if (!projection) {
      await this.redisService.set(`achievement-progress:${progressId}`, data);
    }
    return { data };
  }

  async findByUserId(
    userId: string,
    projection?: MongoProjection,
  ): Promise<{ data: MongoEntity<AchievementProgress> | null }> {
    const normalizedUserId = userId.trim();
    const cacheKey = `achievement-progress:userId:${normalizedUserId}`;

    if (!projection) {
      const cached = await this.redisService.get(cacheKey);
      if (cached) {
        return {
          data: JSON.parse(cached) as MongoEntity<AchievementProgress>,
        };
      }
    }

    const data = await this.achievementProgressRepository.findByUserId(
      normalizedUserId,
      projection,
    );

    if (data && !projection) {
      await this.redisService.set(cacheKey, data);
    }

    return { data };
  }

  async create(createAchievementProgressDto: CreateAchievementProgressDto) {
    await this.userService.findById(createAchievementProgressDto.userId);
    const created = await this.achievementProgressRepository.create({
      userId: createAchievementProgressDto.userId,
      tasks:
        createAchievementProgressDto.tasks ?? createEmptyAchievementTasks(),
    });
    await this.invalidateUserCaches(createAchievementProgressDto.userId);
    return created;
  }

  /**
   * Ensures one empty tasks progress document exists for the user.
   */
  async createUserAchievements(userId: string) {
    const normalizedUserId = userId.trim();
    await this.userService.findById(normalizedUserId);

    const existing =
      await this.achievementProgressRepository.findByUserId(normalizedUserId);
    if (existing) {
      return existing;
    }

    const created = await this.achievementProgressRepository.create({
      userId: normalizedUserId,
      tasks: createEmptyAchievementTasks(),
    });
    await this.invalidateUserCaches(normalizedUserId);
    return created.toObject();
  }

  async updateById(
    id: string,
    updateAchievementProgressDto: UpdateAchievementProgressDto,
  ) {
    const current = (await this.findById(id)).data;

    if (updateAchievementProgressDto.userId) {
      await this.userService.findById(updateAchievementProgressDto.userId);
    }

    const updated = await this.achievementProgressRepository.update(
      id.trim(),
      updateAchievementProgressDto,
    );
    await this.invalidateProgressCaches(
      id.trim(),
      String(current.userId),
      updateAchievementProgressDto.userId,
    );
    return updated;
  }

  async deleteById(id: string) {
    const current = (await this.findById(id)).data;
    const deleted = await this.achievementProgressRepository.delete(id.trim());
    await this.invalidateProgressCaches(id.trim(), String(current.userId));
    return deleted;
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.achievementProgressRepository.deleteByUserId(userId.trim());
    await this.invalidateUserCaches(userId.trim());
    return { status: true };
  }

  /**
   * Wipes progress docs and creates one empty tasks doc per user.
   */
  async seedAchievement(): Promise<AchievementSeedResult & { ok: true }> {
    const userIds = await this.userService.findAllIds();

    await Promise.all(
      userIds.map((userId) =>
        this.achievementProgressRepository.deleteByUserId(userId),
      ),
    );

    let created = 0;
    await Promise.all(
      userIds.map(async (userId) => {
        await this.achievementProgressRepository.create({
          userId,
          tasks: createEmptyAchievementTasks(),
        });
        created += 1;
        await this.invalidateUserCaches(userId);
      }),
    );

    await this.redisService.delPattern('achievement-progress:*');

    return {
      ok: true,
      usersProcessed: userIds.length,
      created,
    };
  }

  private async invalidateProgressCaches(
    progressId: string,
    oldUserId: string,
    newUserId?: string,
  ): Promise<void> {
    await Promise.all([
      this.redisService.del(`achievement-progress:${progressId}`),
      this.invalidateUserCaches(oldUserId),
      newUserId && newUserId !== oldUserId
        ? this.invalidateUserCaches(newUserId)
        : Promise.resolve(),
    ]);
  }

  private async invalidateUserCaches(userId: string): Promise<void> {
    await Promise.all([
      this.redisService.del(`achievement-progress:userId:${userId}`),
      this.redisService.delPattern(
        `achievement-progress:user:${userId}:lang:*`,
      ),
    ]);
  }
}
