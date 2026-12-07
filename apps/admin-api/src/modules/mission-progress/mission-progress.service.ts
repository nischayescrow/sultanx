import { Injectable } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { RedisService } from '@/modules/redis/redis.service';
import { MissionProgressRepository } from './repositories/mission-progress.repository';

/** Read and purge of DriftGame mission progress (no admin edits). */
@Injectable()
export class MissionProgressService {
  constructor(
    private readonly repo: MissionProgressRepository,
    private readonly redisService: RedisService,
  ) {}

  async findByUserId(userId: string) {
    return isValidObjectId(userId) ? this.repo.findByUserId(userId) : [];
  }

  /** Same step as DriftGame's account purge, plus its per-user cache keys. */
  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    if (!isValidObjectId(userId)) return { status: false };
    await this.repo.deleteByUserId(userId);
    await Promise.all([
      this.redisService.del(`missionProgress:user:${userId}`),
      this.redisService.delPattern(`missionProgress:user:${userId}:*`),
    ]);
    return { status: true };
  }
}
