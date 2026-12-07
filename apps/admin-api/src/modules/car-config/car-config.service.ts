import { Injectable } from '@nestjs/common';
import { CarConfigRepository } from './repositories/car-config.repository';

@Injectable()
export class CarConfigService {
  constructor(private readonly carConfigRepo: CarConfigRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.carConfigRepo.deleteByUserId(userId.trim());
    return { status: true };
  }

  async findByUserId(userId: string) {
    return this.carConfigRepo.findByUserId(userId.trim());
  }

  async clearPlateEquip(userId: string, plateAssetId: number): Promise<number> {
    return this.carConfigRepo.clearPlateEquip(userId.trim(), plateAssetId);
  }
}
