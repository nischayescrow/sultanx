import { Injectable } from '@nestjs/common';
import { PlayerInventoryRepository } from './repositories/player-inventory.repository';

@Injectable()
export class PlayerInventoryService {
  constructor(
    private readonly playerInventoryRepo: PlayerInventoryRepository,
  ) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.playerInventoryRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
