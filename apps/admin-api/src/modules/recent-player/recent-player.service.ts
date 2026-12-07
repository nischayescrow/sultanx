import { Injectable } from '@nestjs/common';
import { RecentPlayerRepository } from './repositories/recent-player.repository';

@Injectable()
export class RecentPlayerService {
  constructor(private readonly recentPlayerRepo: RecentPlayerRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.recentPlayerRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
