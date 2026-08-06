import { Injectable } from '@nestjs/common';
import { CarConfigRepository } from './repositories/car-config.repository';

@Injectable()
export class CarConfigService {
  constructor(private readonly carConfigRepo: CarConfigRepository) {}

  async deleteByUserId(userId: string): Promise<{ status: boolean }> {
    await this.carConfigRepo.deleteByUserId(userId.trim());
    return { status: true };
  }
}
