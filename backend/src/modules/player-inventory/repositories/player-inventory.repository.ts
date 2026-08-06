import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { isValidObjectId, Model } from 'mongoose';
import {
  PlayerInventory,
  PlayerInventoryDocument,
} from '../schemas/player-inventory.schema';

@Injectable()
export class PlayerInventoryRepository {
  constructor(
    @InjectModel(PlayerInventory.name)
    private readonly playerInventoryModel: Model<PlayerInventoryDocument>,
  ) {}

  async deleteByUserId(userId: string): Promise<number> {
    if (!isValidObjectId(userId)) {
      throw new BadRequestException('Invalid user id!');
    }

    const result = await this.playerInventoryModel.deleteMany({ userId });
    return result.deletedCount ?? 0;
  }
}
