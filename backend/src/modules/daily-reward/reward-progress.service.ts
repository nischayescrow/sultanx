import {
  forwardRef,
  Inject,
  Injectable,
} from '@nestjs/common';
import { throwNotFoundException } from '@/utils/notFoundException';
import { Types } from 'mongoose';
import { MongoEntity } from '@/types/common.type';
import { UserService } from '../user/user.service';
import {
  CreateRewardProgressDto,
  UpdateRewardProgressDto,
} from './dto/create-reward-progress.dto';
import { DailyRewardRepository } from './repositories/daily-reward.repository';
import { RewardProgressRepository } from './repositories/reward-progress.repository';
import { RewardProgress } from './schemas/reward-progress.schema';
import {
  RewardProgressDoc,
  RewardProgressPayload,
} from './types/daily-reward.type';
import { RedisService } from '../redis/redis.service';

@Injectable()
export class RewardProgressService {
  constructor(
    private readonly rewardProgressRepo: RewardProgressRepository,
    private readonly dailyRewardRepo: DailyRewardRepository,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly redisService: RedisService,
  ) {}

  async findById(id: string): Promise<{ data: RewardProgressDoc }> {
    const rewardProgress = await this.rewardProgressRepo.findById(id.trim());

    return { data: this.toDocument(rewardProgress) };
  }

  async findByUserId(userId: string): Promise<{ data: RewardProgressDoc }> {
    const rewardProgress = await this.rewardProgressRepo.findByUserId(
      userId.trim(),
    );

    return { data: this.toDocument(rewardProgress) };
  }

  async create(dto: CreateRewardProgressDto) {
    const userId = dto.userId.trim();
    await this.assertUserExists(userId);

    const payload: RewardProgressPayload = {
      userId: new Types.ObjectId(userId),
      claimStateMask: dto.claimStateMask ?? 0,
      bumperRewardClaimed: dto.bumperRewardClaimed ?? false,
      currentDay: dto.currentDay ?? (await this.resolveCurrentDay()),
      lastClaimedAt: dto.lastClaimedAt ?? null,
    };

    await this.rewardProgressRepo.create(payload);
    await this.invalidateCaches(undefined, userId);

    return { message: 'Reward progress created successfully' };
  }

  async updateById(id: string, dto: UpdateRewardProgressDto) {
    const rewardProgressId = id.trim();
    const current = await this.rewardProgressRepo.findById(rewardProgressId);
    const payload: Partial<RewardProgressPayload> = {};

    if (dto.userId !== undefined) {
      const userId = dto.userId.trim();
      await this.assertUserExists(userId);
      payload.userId = new Types.ObjectId(userId);
    }

    if (dto.claimStateMask !== undefined) {
      payload.claimStateMask = dto.claimStateMask;
    }

    if (dto.bumperRewardClaimed !== undefined) {
      payload.bumperRewardClaimed = dto.bumperRewardClaimed;
    }

    if (dto.currentDay !== undefined) {
      payload.currentDay = dto.currentDay;
    }

    if (dto.lastClaimedAt !== undefined) {
      payload.lastClaimedAt = dto.lastClaimedAt;
    }

    const updated = await this.rewardProgressRepo.update(
      rewardProgressId,
      payload,
    );
    await this.invalidateCaches(
      rewardProgressId,
      String(updated.userId ?? current.userId),
    );

    return { message: 'Reward progress updated successfully' };
  }

  async deleteById(id: string) {
    const rewardProgressId = id.trim();
    const deleted = await this.rewardProgressRepo.deleteById(rewardProgressId);
    await this.invalidateCaches(rewardProgressId, String(deleted.userId));

    return { message: 'Reward progress deleted successfully' };
  }

  /**
   * Removes reward progress rows for a user. Safe when none exist
   * (used by cascade user deletion).
   */
  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    const normalizedUserId = userId.trim();
    let progressId: string | undefined;

    try {
      const existing = await this.rewardProgressRepo.findByUserId(
        normalizedUserId,
        { _id: 1 },
      );
      progressId = String(existing._id);
    } catch {
      // No progress for this user — still clear caches below.
    }

    await this.rewardProgressRepo.deleteByUserId(normalizedUserId);
    await this.invalidateCaches(progressId, normalizedUserId);

    return { status: true };
  }

  private async resolveCurrentDay(): Promise<number> {
    try {
      const activeCycle = await this.dailyRewardRepo.getActiveOne();
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);

      for (let index = 0; index < activeCycle.rewards.length; index += 1) {
        const rewardDate = new Date(activeCycle.rewards[index].date);
        rewardDate.setUTCHours(0, 0, 0, 0);

        if (today.getTime() === rewardDate.getTime()) {
          return index + 1;
        }
      }
    } catch {
      return 1;
    }

    return 1;
  }

  private toDocument(
    rewardProgress: MongoEntity<RewardProgress>,
  ): RewardProgressDoc {
    return {
      id: String(rewardProgress._id),
      userId: String(rewardProgress.userId),
      claimStateMask: rewardProgress.claimStateMask,
      bumperRewardClaimed: rewardProgress.bumperRewardClaimed,
      currentDay: rewardProgress.currentDay,
      lastClaimedAt: rewardProgress.lastClaimedAt ?? null,
      createdAt: rewardProgress.createdAt,
      updatedAt: rewardProgress.updatedAt,
    };
  }

  private async assertUserExists(userId: string): Promise<void> {
    const user = await this.userService.findById(userId);

    if (!user?.data) {
      throwNotFoundException('User not found!', userId);
    }
  }

  private async invalidateCaches(id?: string, userId?: string): Promise<void> {
    await Promise.all([
      id
        ? this.redisService.del(`dailyRewardProgressData:${id}`)
        : Promise.resolve(),
      userId
        ? this.redisService.del(`dailyRewardProgressData:user:${userId}`)
        : Promise.resolve(),
      userId
        ? this.redisService.delPattern(`getDailyReward:user:${userId}:*`)
        : Promise.resolve(),
    ]);
  }
}
