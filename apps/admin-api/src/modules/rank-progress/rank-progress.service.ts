import { Injectable } from '@nestjs/common';
import { RankProgressRepository } from './repositories/rank-progress.repository';

@Injectable()
export class RankProgressService {
  constructor(private readonly rankProgressRepo: RankProgressRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.rankProgressRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
