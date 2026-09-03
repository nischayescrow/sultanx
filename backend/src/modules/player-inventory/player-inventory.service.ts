import { Injectable, NotFoundException } from '@nestjs/common';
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

  async findByUserId(
    userId: string,
  ): Promise<Record<string, unknown> | null> {
    return this.playerInventoryRepo.findByUserId(userId.trim());
  }

  async requireByUserId(userId: string): Promise<Record<string, unknown>> {
    const inventory = await this.findByUserId(userId);
    if (!inventory) {
      throw new NotFoundException('Player inventory not found!');
    }
    return inventory;
  }

  async updateById(
    id: string,
    data: Record<string, unknown>,
  ): Promise<Record<string, unknown> | null> {
    return this.playerInventoryRepo.updateById(id.trim(), data);
  }
}
