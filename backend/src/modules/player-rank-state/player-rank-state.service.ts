import { Injectable } from '@nestjs/common';
import { isValidObjectId } from 'mongoose';
import { PlayerRankStateRepository } from './repositories/player-rank-state.repository';

/** Read and purge of DriftGame per-season rank state (no admin edits). */
@Injectable()
export class PlayerRankStateService {
  constructor(private readonly repo: PlayerRankStateRepository) {}

  async findByUserId(userId: string) {
    return isValidObjectId(userId) ? this.repo.findByUserId(userId) : [];
  }

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    if (!isValidObjectId(userId)) return { status: false };
    await this.repo.deleteByUserId(userId);
    return { status: true };
  }
}
