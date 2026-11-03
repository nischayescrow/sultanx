import { Injectable } from '@nestjs/common';
import { AchievementProgressTrxnRepository } from './repositories/achievement-progress-trxn.repository';
import { CreateAchievementProgressTrxn } from './types/achievement-progress-trxn.type';

@Injectable()
export class AchievementProgressTrxnService {
  constructor(
    private readonly repo: AchievementProgressTrxnRepository,
  ) {}

  /** Persist one ledger row per newly unlocked achievement tier. */
  async createMany(rows: CreateAchievementProgressTrxn[]): Promise<void> {
    await this.repo.createMany(rows);
  }

  /** Account purge (`achievement-trxn` step). */
  deleteByUserId(userId: string): Promise<number> {
    return this.repo.deleteByUserId(userId);
  }
}
