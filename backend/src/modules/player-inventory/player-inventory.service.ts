import { Injectable, NotFoundException } from '@nestjs/common';
import { RedisService } from '@/modules/redis/redis.service';
import { PlayerInventoryRepository } from './repositories/player-inventory.repository';

@Injectable()
export class PlayerInventoryService {
  constructor(
    private readonly playerInventoryRepo: PlayerInventoryRepository,
    private readonly redisService: RedisService,
  ) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    const id = userId.trim();
    const inventory = await this.playerInventoryRepo.findByUserId(id);
    await this.playerInventoryRepo.deleteByUserId(id);
    await this.invalidateCaches(inventory?._id, id);
    return { status: true };
  }

  async findByUserId(userId: string): Promise<Record<string, unknown> | null> {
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
    const updated = await this.playerInventoryRepo.updateById(id.trim(), data);
    if (updated) await this.invalidateCaches(updated._id, updated.userId);
    return updated;
  }

  /** The keys DriftGame's PlayerInventoryService caches an inventory under. */
  private async invalidateCaches(inventoryId: unknown, userId: unknown) {
    const keyOf = (value: unknown) =>
      value && typeof value === 'object' && 'toString' in value
        ? (value as { toString(): string }).toString()
        : typeof value === 'string'
          ? value
          : null;
    const inv = keyOf(inventoryId);
    const user = keyOf(userId);
    await Promise.all([
      inv ? this.redisService.del(`playerInventoryData:${inv}`) : null,
      user
        ? this.redisService.del(`playerInventoryData:user:mongo:${user}`)
        : null,
      user
        ? this.redisService.delLangKeys(`playerInventoryData:user:${user}`)
        : null,
    ]);
  }
}
