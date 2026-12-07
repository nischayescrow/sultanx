import { Injectable } from '@nestjs/common';
import { LevelProgressRepository } from './repositories/level-progress.repository';

@Injectable()
export class LevelProgressService {
  constructor(private readonly levelProgressRepo: LevelProgressRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.levelProgressRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
